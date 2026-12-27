using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Api.Features.Imports;

public sealed partial class ReleaseImportConfirmationService
{
    /// <summary>
    /// Adds the files to a release that is already in Wanted. Details, tracks, and credits the
    /// release has stay as they are; the import only fills what is missing.
    /// </summary>
    private async Task AddToWantedReleaseAsync(
        TrackMaterializationScope scope,
        WantedReleaseTarget target,
        IReadOnlyList<ReleaseImportDraftTrack> draftTracks,
        ResolvedTrackMaps resolvedTrackMaps,
        IReadOnlyList<ExternalSourceReference> catalogExternalSources,
        CancellationToken cancellationToken)
    {
        Release release = target.Release;
        await SeedSelectedArtistSourceCacheAsync(
            scope.Context, scope.CollectionId, scope.Draft, scope.ArtistSourceCache, cancellationToken);
        await AddMissingRowsAsync(scope, target, draftTracks, resolvedTrackMaps, cancellationToken);
        await AddReleaseFileLinksAsync(
            scope.Context,
            scope.CollectionId,
            release,
            draftTracks,
            resolvedTrackMaps.TrackIdsByDraftTrackId,
            resolvedTrackMaps.ReleaseTrackIdsByDraftTrackId,
            cancellationToken);
        if (!release.Summary.Metadata.CoverImage.HasValue)
        {
            release.UpdateSummary(release.Summary.WithMetadata(await ApplyCoverAsync(
                release.Summary.Metadata, release.Id, scope.CollectionId, scope.Draft, cancellationToken)));
        }

        if (release.ExternalSources.Count == 0)
        {
            release.ReplaceExternalSources(catalogExternalSources);
        }
    }

    private static async Task AddMissingRowsAsync(
        TrackMaterializationScope scope,
        WantedReleaseTarget target,
        IReadOnlyList<ReleaseImportDraftTrack> draftTracks,
        ResolvedTrackMaps resolvedTrackMaps,
        CancellationToken cancellationToken)
    {
        List<ReleaseTrack> rows = [.. target.Release.Tracklist];
        List<ResolvedDraftTrack> resolvedTracks = [];
        bool isChanged = false;
        foreach (ReleaseImportDraftTrack draftTrack in draftTracks)
        {
            if (target.KeptRow(draftTrack) is { } keptRow)
            {
                resolvedTrackMaps.ReleaseTrackIdsByDraftTrackId[draftTrack.Id] = keptRow.Id;
                if (keptRow.TrackId is { } keptTrackId)
                {
                    resolvedTrackMaps.TrackIdsByDraftTrackId[draftTrack.Id] = keptTrackId;
                }

                continue;
            }

            ReleaseTrack? replacedRow = target.RowsByDraftTrackId.GetValueOrDefault(draftTrack.Id);
            TrackPosition position = replacedRow?.Position ?? FreePosition(rows, draftTrack);
            ReleaseTrack row;
            if (draftTrack.TrackMode == ReleaseImportTrackMode.ReleaseOnly)
            {
                row = await CreateReleaseOnlyTrackAsync(position, draftTrack, scope, cancellationToken);
            }
            else
            {
                Track track = await ResolveTrackAsync(scope.Context, scope.CollectionId, draftTrack, cancellationToken);
                resolvedTracks.Add(new ResolvedDraftTrack(draftTrack, track));
                resolvedTrackMaps.TrackIdsByDraftTrackId[draftTrack.Id] = track.Id;
                row = ReleaseTrack.Create(track.Id, position);
            }

            if (replacedRow is not null)
            {
                _ = rows.Remove(replacedRow);
            }

            rows.Add(row);
            resolvedTrackMaps.ReleaseTrackIdsByDraftTrackId[draftTrack.Id] = row.Id;
            isChanged = true;
        }

        if (!isChanged)
        {
            return;
        }

        IReadOnlyDictionary<TrackId, Credit[]> existingCredits = await LoadExistingTrackCreditsAsync(
            scope.Context, scope.CollectionId, [.. resolvedTracks.Select(resolved => resolved.Track.Id)], cancellationToken);
        foreach (ResolvedDraftTrack resolved in resolvedTracks)
        {
            await AddTrackCreditsAsync(scope, resolved.Track, resolved.DraftTrack, existingCredits, cancellationToken);
        }

        target.Release.ReplaceTracklist([.. Releases.ReleaseTrackOrdering.ByPosition(rows)]);
    }

    /// <summary>The number of the file, or the next free one when the release already uses it.</summary>
    private static TrackPosition FreePosition(List<ReleaseTrack> rows, ReleaseImportDraftTrack draftTrack)
    {
        TrackPosition position = PositionForDraftTrack(rows.Count, draftTrack);
        HashSet<TrackPositionKey> used = [.. rows.Select(row => TrackPositionKey.From(row.Position))];
        while (used.Contains(TrackPositionKey.From(position)))
        {
            position = TrackPosition.FromNumber(
                position.Number + 1, draftTrack.Disc ?? string.Empty, draftTrack.Side ?? string.Empty);
        }

        return position;
    }
}
