using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;

namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// Finds base tracks for a versioned import row, such as the original of a remix.
/// A base track needs the base title and at least one shared main artist.
/// </summary>
internal sealed class ImportRelationTargetLookup
{
    private readonly ImportMainArtistLookup _artists;
    private readonly Dictionary<ReleaseImportDraftId, ReleaseImportDraft> _draftsById;
    private readonly TitleIndex<ReleaseImportDraftTrack> _draftTracks;
    private readonly TitleIndex<Track> _catalogTracks;
    private readonly IReadOnlyDictionary<TrackId, IReadOnlyList<ImportMainArtist>> _catalogArtists;

    private ImportRelationTargetLookup(
        ImportMainArtistLookup artists,
        Dictionary<ReleaseImportDraftId, ReleaseImportDraft> draftsById,
        TitleIndex<ReleaseImportDraftTrack> draftTracks,
        TitleIndex<Track> catalogTracks,
        IReadOnlyDictionary<TrackId, IReadOnlyList<ImportMainArtist>> catalogArtists)
    {
        _artists = artists;
        _draftsById = draftsById;
        _draftTracks = draftTracks;
        _catalogTracks = catalogTracks;
        _catalogArtists = catalogArtists;
    }

    public static async Task<ImportRelationTargetLookup> LoadAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        IReadOnlyList<ReleaseImportDraft> drafts,
        IReadOnlyList<ReleaseImportDraftTrack> draftTracks,
        IReadOnlyList<Track> catalogTracks,
        ImportMainArtistLookup artists,
        CancellationToken cancellationToken)
    {
        var catalogIndex = new TitleIndex<Track>(catalogTracks, track => track.Title, track => track.HasNoTitle);
        TrackId[] candidateIds =
        [
            .. draftTracks
                .Select(track => (Track: track, Token: RelationSuggestionAnalyzer.TrySplitLastParenthetical(track.Title)))
                .Where(item => item.Token is not null)
                .SelectMany(item => catalogIndex.FindAll(item.Token!.BaseTitle, item.Track.HasNoTitle))
                .Select(track => track.Id)
        ];

        return new ImportRelationTargetLookup(
            artists,
            drafts.ToDictionary(draft => draft.Id),
            new TitleIndex<ReleaseImportDraftTrack>(draftTracks, track => track.Title, track => track.HasNoTitle),
            catalogIndex,
            await artists.LoadForTracksAsync(context, collectionId, candidateIds, cancellationToken));
    }

    public ImportRelationTargets Find(ReleaseImportDraftTrack source, string baseTitle)
    {
        ImportRelationTargets exact = Find(source, baseTitle, conservative: false);
        return exact.IsEmpty ? Find(source, baseTitle, conservative: true) : exact;
    }

    private ImportRelationTargets Find(ReleaseImportDraftTrack source, string baseTitle, bool conservative)
    {
        IReadOnlyList<ImportMainArtist> sourceArtists = ArtistsOf(source);
        return new ImportRelationTargets(
            [
                .. _draftTracks.Find(baseTitle, source.HasNoTitle, conservative)
                    .Where(track => track.Id != source.Id &&
                        track.DraftId == source.DraftId &&
                        _artists.Compare(sourceArtists, ArtistsOf(track)) is not null)
            ],
            [
                .. _catalogTracks.Find(baseTitle, source.HasNoTitle, conservative)
                    .Where(track => _artists.Compare(sourceArtists, _catalogArtists.GetValueOrDefault(track.Id) ?? []) is not null)
            ]);
    }

    private IReadOnlyList<ImportMainArtist> ArtistsOf(ReleaseImportDraftTrack track)
    {
        return _artists.ForDraftTrack(_draftsById[track.DraftId], track);
    }

    private sealed class TitleIndex<T>(IReadOnlyList<T> tracks, Func<T, string> title, Func<T, bool> hasNoTitle)
    {
        private readonly ILookup<(bool HasNoTitle, string Title), T> _byTitle = tracks.ToLookup(track =>
            (hasNoTitle(track), Key(title(track), hasNoTitle(track), conservative: false)));

        private readonly ILookup<(bool HasNoTitle, string Title), T> _byConservativeTitle = tracks.ToLookup(track =>
            (hasNoTitle(track), Key(title(track), hasNoTitle(track), conservative: true)));

        public IEnumerable<T> FindAll(string baseTitle, bool untitled)
        {
            return Find(baseTitle, untitled, conservative: false).Concat(Find(baseTitle, untitled, conservative: true));
        }

        public IEnumerable<T> Find(string baseTitle, bool untitled, bool conservative)
        {
            return (conservative ? _byConservativeTitle : _byTitle)[(untitled, Key(baseTitle, untitled, conservative))];
        }

        // Tracks without a title are told apart only by their version text.
        private static string Key(string value, bool untitled, bool conservative)
        {
            string text = untitled ? UntitledTrackTitle.VersionText(value) : value;
            return conservative
                ? RelationSuggestionAnalyzer.NormalizeTitleConservative(text)
                : RelationSuggestionAnalyzer.NormalizeTitle(text);
        }
    }
}
