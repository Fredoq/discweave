using DiscWeave.Application.Catalog.OriginalDiscovery;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.Relations;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// Resolves and compares main artists of import rows and catalog tracks within one collection.
/// </summary>
internal sealed class ImportMainArtistLookup
{
    private const string MainArtistRole = "mainArtist";
    private const string AliasRelationType = "aliasOf";

    private readonly Dictionary<ArtistId, string> _namesById;
    private readonly ILookup<string, ArtistId> _idsByName;
    private readonly ILookup<ArtistId, ArtistId> _aliases;

    private ImportMainArtistLookup(IReadOnlyList<Artist> artists, IReadOnlyList<ArtistRelation> aliasRelations)
    {
        _namesById = artists.ToDictionary(artist => artist.Id, artist => artist.Name);
        _idsByName = artists.ToLookup(artist => NameKey(artist.Name), artist => artist.Id, StringComparer.Ordinal);
        _aliases = aliasRelations
            .SelectMany(relation => new[]
            {
                (From: relation.SourceArtistId, To: relation.TargetArtistId),
                (From: relation.TargetArtistId, To: relation.SourceArtistId)
            })
            .ToLookup(pair => pair.From, pair => pair.To);
    }

    public static async Task<ImportMainArtistLookup> LoadAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        CancellationToken cancellationToken)
    {
        Artist[] artists = await context.Artists.AsNoTracking()
            .Where(artist => artist.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        ArtistRelation[] aliasRelations = await context.ArtistRelations.AsNoTracking()
            .Where(relation => relation.CollectionId == collectionId && relation.Type == AliasRelationType)
            .ToArrayAsync(cancellationToken);

        return new ImportMainArtistLookup(artists, aliasRelations);
    }

    /// <summary>
    /// Main artists the row would get on confirmation: its own and inherited ones, or
    /// the release main artists when the row has none.
    /// </summary>
    public IReadOnlyList<ImportMainArtist> ForDraftTrack(ReleaseImportDraft draft, ReleaseImportDraftTrack track)
    {
        ImportMainArtist[] own = MainArtists(track.ArtistCredits, track.ArtistNames, track.SelectedArtistIds, false);
        return draft.IsVariousArtists || (own.Length > 0 && !track.InheritReleaseArtistCredits)
            ? own
            : Distinct(own.Concat(MainArtists(draft.ArtistCredits, draft.ArtistNames, draft.SelectedArtistIds, true)));
    }

    public async Task<IReadOnlyDictionary<TrackId, IReadOnlyList<ImportMainArtist>>> LoadForTracksAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        IReadOnlyCollection<TrackId> trackIds,
        CancellationToken cancellationToken)
    {
        if (trackIds.Count == 0)
        {
            return new Dictionary<TrackId, IReadOnlyList<ImportMainArtist>>();
        }

        TrackId?[] ids = [.. trackIds.Distinct().Select(id => (TrackId?)id)];
        Credit[] credits = await context.Credits.AsNoTracking()
            .Where(credit => credit.CollectionId == collectionId &&
                ids.Contains(EF.Property<TrackId?>(credit, "_targetTrackId")))
            .ToArrayAsync(cancellationToken);

        return credits
            .Where(credit => credit.Roles.Contains(MainArtistRole))
            .GroupBy(credit => ((TrackCreditTarget)credit.Target).TrackId)
            .ToDictionary(
                group => group.Key,
                group => (IReadOnlyList<ImportMainArtist>)Distinct(group.Select(credit =>
                    ForId(credit.Contributor.ArtistId, credit.Contributor.Name))));
    }

    /// <summary>Compares two artist lists, or returns null when no main artist is shared.</summary>
    public ImportArtistOverlap? Compare(IReadOnlyList<ImportMainArtist> left, IReadOnlyList<ImportMainArtist> right)
    {
        ImportMainArtist[] shared = [.. right.Where(artist => left.Any(artist.IsSameAs))];
        if (shared.Length > 0)
        {
            bool isFull = shared.Length == right.Count && left.All(artist => right.Any(artist.IsSameAs));
            return new ImportArtistOverlap(isFull, false, [.. shared.Select(artist => artist.Name)]);
        }

        ImportMainArtist[] aliases = [.. right.Where(artist => left.Any(other => AreAliases(artist, other)))];
        return aliases.Length > 0
            ? new ImportArtistOverlap(false, true, [.. aliases.Select(artist => artist.Name)])
            : null;
    }

    /// <summary>The artist's current name; a credit keeps the name it was written with.</summary>
    public string CurrentName(CreditContributor contributor)
    {
        return _namesById.GetValueOrDefault(contributor.ArtistId, contributor.Name);
    }

    private bool AreAliases(ImportMainArtist left, ImportMainArtist right)
    {
        return left.Ids.Any(id => _aliases[id].Any(right.Ids.Contains));
    }

    private ImportMainArtist[] MainArtists(
        IReadOnlyList<ReleaseImportArtistCredit> credits,
        IReadOnlyList<string> names,
        IReadOnlyList<Guid> selectedIds,
        bool fallBackToAllRoles)
    {
        if (credits.Count == 0)
        {
            return Distinct(names.Select((name, index) =>
                ToMainArtist(index < selectedIds.Count ? selectedIds[index] : null, name)));
        }

        ReleaseImportArtistCredit[] main = [.. credits.Where(IsMainArtist)];
        return Distinct((main.Length > 0 || !fallBackToAllRoles ? main : credits)
            .Select(credit => ToMainArtist(credit.ArtistId, credit.Name)));
    }

    private ImportMainArtist ToMainArtist(Guid? selectedId, string name)
    {
        return selectedId is { } id
            ? ForId(new ArtistId(id), name)
            : new ImportMainArtist(name.Trim(), NameKey(name), _idsByName[NameKey(name)].ToHashSet());
    }

    private ImportMainArtist ForId(ArtistId id, string fallbackName)
    {
        string name = _namesById.GetValueOrDefault(id, fallbackName);
        return new ImportMainArtist(name, NameKey(name), new HashSet<ArtistId> { id });
    }

    private static ImportMainArtist[] Distinct(IEnumerable<ImportMainArtist> artists)
    {
        List<ImportMainArtist> result = [];
        foreach (ImportMainArtist artist in artists)
        {
            if ((artist.NameKey.Length > 0 || artist.Ids.Count > 0) && !result.Any(artist.IsSameAs))
            {
                result.Add(artist);
            }
        }

        return [.. result];
    }

    private static bool IsMainArtist(ReleaseImportArtistCredit credit)
    {
        return credit.Role == MainArtistRole ||
            string.Equals(credit.Role, "Main artist", StringComparison.OrdinalIgnoreCase);
    }

    private static string NameKey(string name)
    {
        return OriginalDiscoveryTextNormalizer.ForParserToken(name);
    }
}
