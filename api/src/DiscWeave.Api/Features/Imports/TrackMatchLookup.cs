using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;

namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// Finds catalog tracks that may be the same recording as an import row. A candidate
/// needs a matching title and at least one shared main artist.
/// </summary>
internal sealed class TrackMatchLookup
{
    private const int MaximumMatches = 5;
    private const int DurationToleranceSeconds = 2;
    private const int NamedVersionToleranceSeconds = 5;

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
        var titles = new TitleIndex(
            catalogTracks,
            await RemixerCreditTitles.LoadAsync(context, collectionId, artists, cancellationToken));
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
                    .ThenBy(match => match.Reason is Reasons.TitleVariant or Reasons.RemixerCredit ? 1 : 0)
                    .ThenBy(match => match.LengthDifference ?? int.MaxValue)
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
        // A track found under another title key was found through its credited remixer.
        bool isRemixerCredit = TitleIndex.Key(draftTrack.HasNoTitle, draftTrack.Title) != TitleIndex.Key(track.HasNoTitle, track.Title);
        return draftTrack.HasNoTitle
            ? RankUntitled(draftTrack, track, overlap, difference, isRemixerCredit)
            : RankTitled(draftTrack, track, overlap, difference, isRemixerCredit);
    }

    private static RankedMatch? RankUntitled(
        ReleaseImportDraftTrack draftTrack,
        Track track,
        ImportArtistOverlap overlap,
        int? difference,
        bool isRemixerCredit)
    {
        // Several untitled tracks by one artist are common, so length must agree too.
        // The same named version leaves less room for a mix-up than a bare "Untitled".
        string version = TrackMatchTitle.NoTitleVersionKey(draftTrack.Title);
        bool isSameNamedVersion = version.Length > 0 &&
            HasSameVersion(version, TrackMatchTitle.NoTitleVersionKey(track.Title), isRemixerCredit);
        int tolerance = isSameNamedVersion ? NamedVersionToleranceSeconds : DurationToleranceSeconds;
        string reason = isRemixerCredit ? Reasons.RemixerCredit : Reasons.NoTitle;

        return difference <= tolerance ? new RankedMatch(track, false, reason, overlap, difference) : null;
    }

    private static RankedMatch? RankTitled(
        ReleaseImportDraftTrack draftTrack,
        Track track,
        ImportArtistOverlap overlap,
        int? difference,
        bool isRemixerCredit)
    {
        bool isSameVersion = HasSameVersion(
            TrackMatchTitle.VariantKey(draftTrack.Title), TrackMatchTitle.VariantKey(track.Title), isRemixerCredit);
        if (!isSameVersion && !(difference <= DurationToleranceSeconds))
        {
            return null;
        }

        if (isRemixerCredit)
        {
            return new RankedMatch(track, false, Reasons.RemixerCredit, overlap, difference);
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

    /// <summary>False when the row says "X Mix" and the catalog says "X Remix", or the other way round.</summary>
    private static bool HasSameVersion(string draftKey, string trackKey, bool isRemixerCredit)
    {
        return isRemixerCredit ? draftKey.EndsWith(" remix", StringComparison.Ordinal) : draftKey == trackKey;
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
        public const string RemixerCredit = "remixerCredit";
    }

    private sealed record RankedMatch(
        Track Track,
        bool IsExact,
        string? Reason,
        ImportArtistOverlap? Overlap,
        int? LengthDifference)
    {
        public string Code => (Reason, IsExact) switch
        {
            (null, _) => "linked",
            (_, true) => "exact",
            _ => "possible"
        };
    }

    private sealed class TitleIndex(IReadOnlyList<Track> tracks, RemixerCreditTitles remixerTitles)
    {
        private readonly ILookup<(bool HasNoTitle, string Title), Track> _tracks = tracks
            .SelectMany(track => remixerTitles.ForTrack(track)
                .Prepend(track.Title)
                .Select(title => (Key: Key(track.HasNoTitle, title), Track: track))
                .Distinct())
            .ToLookup(item => item.Key, item => item.Track);

        public static (bool HasNoTitle, string Title) Key(bool hasNoTitle, string title)
        {
            string key = hasNoTitle ? TrackMatchTitle.NoTitleVersionKey(title) : TrackMatchTitle.VariantKey(title);
            return (hasNoTitle, TrackMatchTitle.LooseKey(key));
        }

        public Track[] Find(ReleaseImportDraftTrack track)
        {
            return [.. _tracks[Key(track.HasNoTitle, track.Title)]];
        }
    }
}
