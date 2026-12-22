using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// Finds catalog tracks that may be the same recording as an import row. A candidate
/// needs a matching title and at least one shared main artist.
/// </summary>
internal sealed class TrackMatchLookup
{
    private const int MaximumMatches = 5;
    private const int NoTitleDurationToleranceSeconds = 2;

    private readonly Dictionary<ReleaseImportDraftTrackId, IReadOnlyList<TrackMatchResponse>> _matches;

    private TrackMatchLookup(Dictionary<ReleaseImportDraftTrackId, IReadOnlyList<TrackMatchResponse>> matches)
    {
        _matches = matches;
    }

    public IReadOnlyList<TrackMatchResponse> ForTrack(ReleaseImportDraftTrack track)
    {
        return _matches.GetValueOrDefault(track.Id) ?? [];
    }

    public static async Task<TrackMatchLookup> LoadAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        IReadOnlyList<ReleaseImportDraft> drafts,
        IReadOnlyList<ReleaseImportDraftTrack> draftTracks,
        IReadOnlyList<Track> catalogTracks,
        ImportMainArtistLookup artists,
        CancellationToken cancellationToken)
    {
        var titles = new TitleIndex(catalogTracks);
        var catalogById = catalogTracks.ToDictionary(track => track.Id);
        var draftsById = drafts.ToDictionary(draft => draft.Id);
        var candidates = draftTracks.ToDictionary(track => track.Id, titles.Find);
        IReadOnlyDictionary<TrackId, IReadOnlyList<ImportMainArtist>> artistsByTrack = await artists.LoadForTracksAsync(
            context, collectionId, [.. candidates.Values.SelectMany(tracks => tracks).Select(track => track.Id)], cancellationToken);

        Dictionary<ReleaseImportDraftTrackId, RankedMatch[]> ranked = [];
        foreach (ReleaseImportDraftTrack draftTrack in draftTracks)
        {
            IReadOnlyList<ImportMainArtist> draftArtists = artists.ForDraftTrack(draftsById[draftTrack.DraftId], draftTrack);
            List<RankedMatch> matches =
            [
                .. candidates[draftTrack.Id]
                    .Select(track => Rank(draftTrack, track, artists.Compare(draftArtists, artistsByTrack.GetValueOrDefault(track.Id) ?? [])))
                    .OfType<RankedMatch>()
                    .OrderBy(match => match.IsExact ? 0 : 1)
                    .ThenBy(match => match.Reason == Reasons.TitleVariant ? 1 : 0)
                    .ThenBy(match => match.DurationDifference ?? int.MaxValue)
                    .ThenBy(match => match.Track.Title, StringComparer.OrdinalIgnoreCase)
                    .ThenBy(match => match.Track.Id.Value)
            ];
            RankedMatch? selected = null;
            if (draftTrack.SelectedTrackId is { } selectedId && catalogById.TryGetValue(selectedId, out Track? selectedTrack))
            {
                // The linked track is always described, even when the row no longer matches it.
                selected = matches.Find(match => match.Track.Id == selectedId) ??
                    new RankedMatch(selectedTrack, false, null, null, null);
            }

            RankedMatch[] top = [.. matches.Take(MaximumMatches)];
            ranked[draftTrack.Id] = selected is null || top.Contains(selected) ? top : [selected, .. top];
        }

        IReadOnlyDictionary<TrackId, TrackMatchDetails> details = await TrackMatchDetails.LoadAsync(
            context, collectionId, artists,
            [.. ranked.Values.SelectMany(matches => matches).Select(match => match.Track).DistinctBy(track => track.Id)],
            cancellationToken);

        return new TrackMatchLookup(ranked.ToDictionary(
            pair => pair.Key,
            pair => (IReadOnlyList<TrackMatchResponse>)[.. pair.Value.Select(match => ToResponse(match, details[match.Track.Id]))]));
    }

    private static TrackMatchResponse ToResponse(RankedMatch match, TrackMatchDetails details)
    {
        return details.ToResponse(match.Code) with
        {
            Reason = match.Reason,
            SharedArtists = match.Overlap?.SharedNames ?? [],
            ViaAlias = match.Overlap?.ViaAlias ?? false
        };
    }

    private static RankedMatch? Rank(ReleaseImportDraftTrack draftTrack, Track track, ImportArtistOverlap? overlap)
    {
        if (overlap is null)
        {
            return null;
        }

        int? difference = DurationDifference(draftTrack, track);
        if (draftTrack.HasNoTitle)
        {
            // Several untitled tracks by one artist are common, so length must agree too.
            return difference <= NoTitleDurationToleranceSeconds
                ? new RankedMatch(track, false, Reasons.NoTitle, overlap, difference)
                : null;
        }

        bool sameTitle = TrackMatchTitle.ExactKey(draftTrack.Title) == TrackMatchTitle.ExactKey(track.Title);
        string reason = (sameTitle, overlap.IsFull) switch
        {
            (true, true) => Reasons.TitleAndArtists,
            (true, false) => Reasons.SharedArtist,
            _ => Reasons.TitleVariant
        };

        return new RankedMatch(track, reason == Reasons.TitleAndArtists, reason, overlap, difference);
    }

    private static int? DurationDifference(ReleaseImportDraftTrack draftTrack, Track track)
    {
        return draftTrack.Duration is { } duration && track.Details.Duration is PresentOptionalValue<TimeSpan> present
            ? Math.Abs((int)duration.TotalSeconds - (int)present.Value.TotalSeconds)
            : null;
    }

    private static class Reasons
    {
        public const string TitleAndArtists = "titleAndArtists";
        public const string SharedArtist = "sharedArtist";
        public const string TitleVariant = "titleVariant";
        public const string NoTitle = "noTitle";
    }

    private sealed record RankedMatch(
        Track Track,
        bool IsExact,
        string? Reason,
        ImportArtistOverlap? Overlap,
        int? DurationDifference)
    {
        public string Code => Reason is null ? "linked" : IsExact ? "exact" : "possible";
    }

    private sealed class TitleIndex(IReadOnlyList<Track> tracks)
    {
        private readonly ILookup<string, Track> _titled = tracks
            .Where(track => !track.HasNoTitle)
            .ToLookup(track => TrackMatchTitle.VariantKey(track.Title), StringComparer.Ordinal);

        private readonly ILookup<string, Track> _untitled = tracks
            .Where(track => track.HasNoTitle)
            .ToLookup(track => TrackMatchTitle.NoTitleVersionKey(track.Title), StringComparer.Ordinal);

        public Track[] Find(ReleaseImportDraftTrack track)
        {
            return
            [
                .. track.HasNoTitle
                    ? _untitled[TrackMatchTitle.NoTitleVersionKey(track.Title)]
                    : _titled[TrackMatchTitle.VariantKey(track.Title)]
            ];
        }
    }
}
