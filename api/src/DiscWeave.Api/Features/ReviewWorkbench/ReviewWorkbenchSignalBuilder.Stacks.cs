using DiscWeave.Application.Catalog.TrackStacks;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.Relations;
using DiscWeave.Domain.Settings;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using DiscWeave.Infrastructure.Persistence.Queries;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.ReviewWorkbench;

public static partial class ReviewWorkbenchSignalBuilder
{
    private static async Task<TrackStackContext> LoadTrackStackContextAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        IReadOnlyList<Track> tracks,
        IReadOnlyList<Credit> credits,
        ILookup<Guid, Guid> mainArtists,
        CancellationToken cancellationToken)
    {
        IReadOnlyList<string> stackTypeCodes = await TrackStackSettingsReader.GetDefaultRelationTypeCodesAsync(
            context, collectionId, cancellationToken);
        CollectionDictionaryEntry[] activeTypes = await context.CollectionDictionaryEntries.AsNoTracking()
            .Where(entry =>
                entry.CollectionId == collectionId &&
                entry.Kind == DictionaryKind.TrackRelationType &&
                entry.IsActive)
            .OrderBy(entry => entry.SortOrder)
            .ThenBy(entry => entry.Code)
            .ToArrayAsync(cancellationToken);
        TrackRelation[] relations = await context.TrackRelations.AsNoTracking()
            .Where(relation => relation.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        TrackRelation[] stackRelations =
        [
            .. relations.Where(relation => stackTypeCodes.Contains(relation.RelationType, StringComparer.Ordinal))
        ];
        ILookup<Guid, Guid> remixers = CreditedArtists(credits, RemixerRole);
        ArtistId[] remixerIds = [.. remixers.SelectMany(ids => ids).Distinct().Select(id => new ArtistId(id))];
        Dictionary<Guid, string> remixerNames = await context.Artists.AsNoTracking()
            .Where(artist => artist.CollectionId == collectionId && remixerIds.Contains(artist.Id))
            .ToDictionaryAsync(artist => artist.Id.Value, artist => artist.Name, cancellationToken);

        return new TrackStackContext(
            new TrackStackGraph(tracks, stackRelations),
            relations,
            [.. stackRelations.Select(relation => (relation.SourceTrackId, relation.TargetTrackId))],
            [
                .. activeTypes
                    .Where(entry => stackTypeCodes.Contains(entry.Code, StringComparer.Ordinal))
                    .Select(entry => new ReviewWorkbenchStackReview.RelationTypeOption(entry.Code, entry.Name))
            ],
            mainArtists,
            remixers,
            remixerNames);
    }

    private sealed record TrackStackContext(
        TrackStackGraph Graph,
        IReadOnlyList<TrackRelation> Relations,
        HashSet<(TrackId Source, TrackId Target)> StackLinks,
        IReadOnlyList<ReviewWorkbenchStackReview.RelationTypeOption> RelationTypes,
        ILookup<Guid, Guid> MainArtists,
        ILookup<Guid, Guid> Remixers,
        Dictionary<Guid, string> RemixerNames)
    {
        public bool IsStackType(string relationTypeCode)
        {
            return RelationTypes.Any(type => type.Code == relationTypeCode);
        }

        public bool AreLinked(TrackId left, TrackId right)
        {
            return StackLinks.Contains((left, right)) || StackLinks.Contains((right, left));
        }

        public bool HasRemixer(TrackId trackId)
        {
            return Remixers.Contains(trackId.Value);
        }

        public string RemixerIdentity(TrackId trackId)
        {
            return ArtistIdentity(Remixers[trackId.Value]);
        }

        public string RemixerText(TrackId trackId)
        {
            return string.Join(", ", Remixers[trackId.Value]
                .Distinct()
                .Select(id => RemixerNames.GetValueOrDefault(id, "Unknown artist"))
                .Order(StringComparer.OrdinalIgnoreCase));
        }

        public bool ShareMainArtist(TrackId left, TrackId right)
        {
            return MainArtists[left.Value].Intersect(MainArtists[right.Value]).Any();
        }

        /// <summary>Lets the user add any of the tracks to the stack of another one.</summary>
        public ReviewWorkbenchStackReview? Review(IReadOnlyList<Track> tracks)
        {
            return RelationTypes.Count == 0
                ? null
                : new ReviewWorkbenchStackReview
                {
                    RelationTypes = RelationTypes,
                    Tracks = [.. tracks.Select(StackTrackFor)]
                };
        }

        /// <summary>
        /// Suggests adding the source to the stack of one of the originals. A source that is the
        /// root of its own stack brings its members along.
        /// </summary>
        public ReviewWorkbenchStackReview? Suggest(
            Track source,
            IReadOnlyList<Track> originals,
            string relationTypeCode,
            Track? suggestedOriginal)
        {
            return !IsStackType(relationTypeCode)
                ? null
                : new ReviewWorkbenchStackReview
                {
                    SourceTrackId = source.Id.Value,
                    SuggestedRelationTypeCode = relationTypeCode,
                    SuggestedOriginalTrackId = suggestedOriginal?.Id.Value,
                    SourceMembers =
                    [
                        .. Graph.Project(source).Members.Select(member => new ReviewWorkbenchStackReview.StackMember(
                            member.Track.Id.Value,
                            member.Track.Title,
                            member.RelationType.Value,
                            HasRemixer(member.Track.Id) ? RemixerText(member.Track.Id) : null))
                    ],
                    RelationTypes = RelationTypes,
                    Tracks = [StackTrackFor(source), .. originals.Select(StackTrackFor)]
                };
        }

        private ReviewWorkbenchStackReview.StackTrack StackTrackFor(Track track)
        {
            Track? root = Graph.FindRoot(track.Id);
            return new ReviewWorkbenchStackReview.StackTrack(
                track.Id.Value,
                Graph.IsStandalone(track.Id),
                root is null
                    ? null
                    : new ReviewWorkbenchStackReview.StackRoot(
                        root.Id.Value, root.Title, root.Metadata.IsOriginal, Graph.HasMembers(root.Id)));
        }
    }
}
