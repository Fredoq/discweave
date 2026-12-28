using DiscWeave.Application.Catalog.OriginalDiscovery;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

/// <summary>Finds the Wanted release that imported files belong to and maps files to its tracklist.</summary>
internal static class WantedReleaseImport
{
    private const string MainArtistRole = "mainArtist";
    private static readonly TimeSpan DurationTolerance = TimeSpan.FromSeconds(3);

    public static async Task<IReadOnlyList<WantedReleaseMatchResponse>> FindMatchesAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportDraft draft,
        IReadOnlyList<ReleaseImportDraftTrack> includedTracks,
        CancellationToken cancellationToken)
    {
        if (draft.SourceKind != ReleaseImportSourceKind.LocalFiles)
        {
            return [];
        }

        OwnedItem[] wantedItems = await context.OwnedItems.AsNoTracking()
            .Where(item => item.CollectionId == collectionId &&
                EF.Property<OwnershipStatus>(item, "_status") == OwnershipStatus.Wanted)
            .ToArrayAsync(cancellationToken);
        ReleaseId[] wantedIds = [.. wantedItems.Select(item => item.ReleaseId).Distinct()];
        Release[] wantedReleases = await context.Releases.AsNoTracking()
            .Include("_externalSources")
            .Where(release => release.CollectionId == collectionId && wantedIds.Contains(release.Id))
            .ToArrayAsync(cancellationToken);
        string titleKey = TrackMatchTitle.VariantKey(draft.Title);
        HashSet<string> discogsIds =
        [
            .. draft.ExternalSources
                .Where(source => source.ProviderCode == "discogs" && source.ResourceType == "release")
                .Select(source => source.ExternalId)
        ];
        Release[] candidates =
        [
            .. wantedReleases.Where(release => IsSameDiscogsRelease(release, discogsIds) ||
                TrackMatchTitle.VariantKey(release.Summary.Title) == titleKey)
        ];
        if (candidates.Length == 0)
        {
            return [];
        }

        ILookup<ReleaseId, CreditContributor> artists = await LoadMainArtistsAsync(
            context, collectionId, candidates, cancellationToken);
        Dictionary<TrackId, Track> catalogTracks = await LoadTracksAsync(
            context, collectionId, candidates, cancellationToken);
        ILookup<ReleaseId, string> mediums = wantedItems.ToLookup(item => item.ReleaseId, MediumCode);
        List<WantedReleaseMatchResponse> matches = [];
        foreach (Release release in candidates)
        {
            int matchedTracks = MatchRows(includedTracks, release, catalogTracks).Count;
            bool isSameRelease = IsSameDiscogsRelease(release, discogsIds);
            // Many releases share a title, so a title alone is not enough.
            if (!isSameRelease && !HasSameArtist(draft, artists[release.Id]) && matchedTracks * 2 < includedTracks.Count)
            {
                continue;
            }

            matches.Add(new WantedReleaseMatchResponse(
                release.Id.Value,
                release.Summary.Title,
                release.IsVariousArtists
                    ? ["Various Artists"]
                    : [.. artists[release.Id].Select(artist => artist.Name).Distinct(StringComparer.Ordinal)],
                release.Summary.Metadata.Year is PresentOptionalValue<int> year ? year.Value : null,
                [.. mediums[release.Id].Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal)],
                isSameRelease,
                matchedTracks,
                includedTracks.Count));
        }

        return
        [
            .. matches
                .OrderByDescending(match => match.IsSameDiscogsRelease)
                .ThenByDescending(match => match.MatchedTrackCount)
                .ThenByDescending(match => match.WantedMediums.Contains("digital"))
                .ThenBy(match => match.ReleaseId)
        ];
    }

    public static async Task<WantedReleaseTarget> LoadTargetAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportDraft draft,
        Guid releaseId,
        IReadOnlyList<ReleaseImportDraftTrack> includedTracks,
        CancellationToken cancellationToken)
    {
        if (draft.SourceKind != ReleaseImportSourceKind.LocalFiles)
        {
            throw new DomainException(
                "release_import.wanted_release_files_required", "Only imported files can be added to a Wanted release");
        }

        var typedReleaseId = new ReleaseId(releaseId);
        Release? release = await context.Releases.Include("_externalSources").SingleOrDefaultAsync(
            candidate => candidate.CollectionId == collectionId && candidate.Id == typedReleaseId,
            cancellationToken);
        bool isWanted = release is not null && await context.OwnedItems.AnyAsync(
            item => item.CollectionId == collectionId &&
                EF.Property<ReleaseId>(item, "_releaseId") == typedReleaseId &&
                EF.Property<OwnershipStatus>(item, "_status") == OwnershipStatus.Wanted,
            cancellationToken);
        if (release is null || !isWanted)
        {
            throw new DomainException(
                "release_import.wanted_release_changed", "The selected release is no longer in Wanted; choose again");
        }

        Dictionary<TrackId, Track> catalogTracks = await LoadTracksAsync(
            context, collectionId, [release], cancellationToken);
        return new WantedReleaseTarget(release, MatchRows(includedTracks, release, catalogTracks));
    }

    /// <summary>
    /// Maps every file to at most one tracklist row: by the linked track, then by title, then by
    /// the same number and length.
    /// </summary>
    private static Dictionary<ReleaseImportDraftTrackId, ReleaseTrack> MatchRows(
        IReadOnlyList<ReleaseImportDraftTrack> draftTracks,
        Release release,
        Dictionary<TrackId, Track> catalogTracks)
    {
        ReleaseRow[] rows = [.. release.Tracklist.Select(row => ToRow(row, catalogTracks))];
        Dictionary<ReleaseImportDraftTrackId, ReleaseTrack> matches = [];
        Match((draft, row) => draft.SelectedTrackId is { } trackId && row.Track.TrackId == trackId);
        Match((draft, row) => !draft.HasNoTitle && row.TitleKey is { } titleKey &&
            TrackMatchTitle.VariantKey(draft.Title) == titleKey);
        Match((draft, row) => IsSamePosition(draft, row.Track) && draft.Duration is { } duration &&
            row.Duration is { } rowDuration && (duration - rowDuration).Duration() <= DurationTolerance);
        return matches;

        void Match(Func<ReleaseImportDraftTrack, ReleaseRow, bool> isMatch)
        {
            foreach (ReleaseImportDraftTrack draftTrack in draftTracks.Where(track => !matches.ContainsKey(track.Id)))
            {
                ReleaseTrack[] free =
                [
                    .. rows.Where(row => !matches.ContainsValue(row.Track) && isMatch(draftTrack, row))
                        .Select(row => row.Track)
                ];
                // The same title can repeat on a release; then only the number tells the rows apart.
                ReleaseTrack? match = free.Length == 1
                    ? free[0]
                    : free.FirstOrDefault(row => IsSamePosition(draftTrack, row));
                if (match is not null)
                {
                    matches.Add(draftTrack.Id, match);
                }
            }
        }
    }

    private static ReleaseRow ToRow(ReleaseTrack row, Dictionary<TrackId, Track> catalogTracks)
    {
        Track? track = row.TrackId is { } trackId ? catalogTracks.GetValueOrDefault(trackId) : null;
        string? title = (track, row.TitleOverride) switch
        {
            ({ HasNoTitle: false } titled, _) => titled.Title,
            (null, PresentOptionalValue<string> rowTitle) when !row.HasNoTitle => rowTitle.Value,
            _ => null
        };
        TimeSpan? duration = (track?.Details ?? row.Details).Duration is PresentOptionalValue<TimeSpan> present
            ? present.Value
            : null;
        return new ReleaseRow(row, title is null ? null : TrackMatchTitle.VariantKey(title), duration);
    }

    private static bool IsSamePosition(ReleaseImportDraftTrack draftTrack, ReleaseTrack row)
    {
        return draftTrack.Position == row.Position.Number &&
            (draftTrack.Disc ?? string.Empty) == Marker(row.Position.Disc) &&
            (draftTrack.Side ?? string.Empty) == Marker(row.Position.Side);
    }

    private static string Marker(IOptionalValue<string> marker)
    {
        return marker is PresentOptionalValue<string> present ? present.Value : string.Empty;
    }

    private static bool IsSameDiscogsRelease(Release release, HashSet<string> discogsIds)
    {
        return release.ExternalSources.Any(source => source.ProviderName == "discogs" &&
            source.ResourceType == "release" && discogsIds.Contains(source.ExternalId));
    }

    private static bool HasSameArtist(ReleaseImportDraft draft, IEnumerable<CreditContributor> releaseArtists)
    {
        ReleaseImportArtistCredit[] credits = [.. draft.ArtistCredits.Where(credit => credit.Role == MainArtistRole)];
        HashSet<Guid> ids = [.. credits.Select(credit => credit.ArtistId).OfType<Guid>(), .. draft.SelectedArtistIds];
        HashSet<string> names =
        [
            .. credits.Select(credit => credit.Name)
                .Concat(credits.Length == 0 ? draft.ArtistNames : [])
                .Select(OriginalDiscoveryTextNormalizer.ForArtistKey)
        ];
        return releaseArtists.Any(artist => ids.Contains(artist.ArtistId.Value) ||
            names.Contains(OriginalDiscoveryTextNormalizer.ForArtistKey(artist.Name)));
    }

    private static async Task<ILookup<ReleaseId, CreditContributor>> LoadMainArtistsAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Release[] releases,
        CancellationToken cancellationToken)
    {
        ReleaseId?[] ids = [.. releases.Select(release => (ReleaseId?)release.Id)];
        Credit[] credits = await context.Credits.AsNoTracking()
            .Where(credit => credit.CollectionId == collectionId &&
                ids.Contains(EF.Property<ReleaseId?>(credit, "_targetReleaseId")))
            .ToArrayAsync(cancellationToken);
        return credits.Where(credit => credit.Roles.Contains(MainArtistRole))
            .ToLookup(credit => ((ReleaseCreditTarget)credit.Target).ReleaseId, credit => credit.Contributor);
    }

    private static async Task<Dictionary<TrackId, Track>> LoadTracksAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Release[] releases,
        CancellationToken cancellationToken)
    {
        TrackId[] ids =
        [
            .. releases.SelectMany(release => release.Tracklist).Select(row => row.TrackId).OfType<TrackId>().Distinct()
        ];
        return await context.Tracks.AsNoTracking()
            .Where(track => track.CollectionId == collectionId && ids.Contains(track.Id))
            .ToDictionaryAsync(track => track.Id, cancellationToken);
    }

    private static string MediumCode(OwnedItem item)
    {
        return item.Holding.Medium.Type switch
        {
            OwnedItemType.Digital => "digital",
            OwnedItemType.Vinyl => "vinyl",
            OwnedItemType.Cd => "cd",
            OwnedItemType.Cassette => "cassette",
            OwnedItemType.Other => "other",
            _ => throw new InvalidOperationException("Medium type is not supported")
        };
    }

    private sealed record ReleaseRow(ReleaseTrack Track, string? TitleKey, TimeSpan? Duration);
}
