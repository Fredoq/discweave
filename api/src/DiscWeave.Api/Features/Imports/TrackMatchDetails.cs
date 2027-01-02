using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

/// <summary>Display details that let a collector tell catalog tracks apart.</summary>
internal sealed record TrackMatchDetails(
    Track Track,
    IReadOnlyList<string> Artists,
    TrackMatchReleaseResponse? Release,
    bool HasFile)
{
    public static async Task<IReadOnlyDictionary<TrackId, TrackMatchDetails>> LoadAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ImportMainArtistLookup artists,
        IReadOnlyList<Track> tracks,
        CancellationToken cancellationToken)
    {
        TrackId[] trackIds = [.. tracks.Select(track => track.Id)];
        if (trackIds.Length == 0)
        {
            return new Dictionary<TrackId, TrackMatchDetails>();
        }

        IReadOnlyDictionary<TrackId, IReadOnlyList<ImportMainArtist>> artistsByTrack =
            await artists.LoadForTracksAsync(context, collectionId, trackIds, cancellationToken);
        Release[] releases = await context.Releases.AsNoTracking()
            .Where(release => release.CollectionId == collectionId &&
                release.Tracklist.Any(row => row.TrackId.HasValue && trackIds.Contains(row.TrackId.Value)))
            .ToArrayAsync(cancellationToken);
        var releaseByTrack = releases
            .OrderBy(release => release.Summary.Metadata.Year is PresentOptionalValue<int> year ? year.Value : int.MaxValue)
            .ThenBy(release => release.Summary.Title, StringComparer.OrdinalIgnoreCase)
            .ThenBy(release => release.Id.Value)
            .SelectMany(release => release.Tracklist
                .Where(row => row.TrackId is not null)
                .OrderBy(row => row.Position.Number)
                .Select(row => (TrackId: row.TrackId.GetValueOrDefault(), Release: new TrackMatchReleaseResponse(
                    release.Id.Value,
                    release.Summary.Title,
                    row.Position.Number,
                    TextOrNull(row.Position.Disc),
                    TextOrNull(row.Position.Side)))))
            .DistinctBy(row => row.TrackId)
            .ToDictionary(row => row.TrackId, row => row.Release);

        LinkedTrackFiles files = await LinkedTrackFiles.LoadAsync(
            context, collectionId, [.. trackIds.Select(id => (TrackId?)id)], cancellationToken);

        return tracks.ToDictionary(
            track => track.Id,
            track => new TrackMatchDetails(
                track,
                [.. (artistsByTrack.GetValueOrDefault(track.Id) ?? []).Select(artist => artist.Name)],
                releaseByTrack.GetValueOrDefault(track.Id),
                files.Find(track.Id) is not null));
    }

    public TrackMatchResponse ToResponse(string match)
    {
        return new TrackMatchResponse(
            Track.Id.Value,
            Track.Title,
            Track.HasNoTitle,
            match,
            null,
            [],
            false,
            Artists,
            Track.Metadata.VersionYear is PresentOptionalValue<int> year ? year.Value : null,
            Track.Details.Duration is PresentOptionalValue<TimeSpan> duration ? (int)duration.Value.TotalSeconds : null,
            Release,
            HasFile);
    }

    private static string? TextOrNull(IOptionalValue<string> value)
    {
        return value is PresentOptionalValue<string> present ? present.Value : null;
    }
}
