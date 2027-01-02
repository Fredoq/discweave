using DiscWeave.Domain.Catalog;
using DiscWeave.Api.Features.Releases;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public sealed partial class ReleaseImportConfirmationService
{
    internal static async Task<Release?> FindExistingReleaseForSelectedTracksAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportDraft draft,
        ReleaseImportDraftTrack[] tracks,
        CancellationToken cancellationToken)
    {
        TrackId[] selectedTrackIds =
        [
            .. ReleaseTrackOrdering.ByPosition(
                tracks.Select((track, index) => (track.SelectedTrackId, Position: PositionForDraftTrack(index, track))),
                static track => track.Position)
                .Select(track => track.SelectedTrackId)
                .OfType<TrackId>()
        ];
        if (selectedTrackIds.Length != tracks.Length)
        {
            return null;
        }

        Release[] candidates = await context.Releases
            .Include(release => release.Tracklist)
            .Where(release => release.CollectionId == collectionId && release.Summary.Title == draft.Title)
            .ToArrayAsync(cancellationToken);

        return candidates.FirstOrDefault(release =>
        {
            TrackId[] linkedTrackIds =
            [
                .. ReleaseTrackOrdering.ByPosition(release.Tracklist)
                .Select(track => track.TrackId)
                .OfType<TrackId>()
            ];

            return linkedTrackIds.Length == selectedTrackIds.Length &&
                linkedTrackIds.SequenceEqual(selectedTrackIds);
        });
    }

    internal static async Task<Release?> FindPartialDuplicateReleaseAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportDraft draft,
        ReleaseImportDraftTrack[] tracks,
        CancellationToken cancellationToken)
    {
        TrackId[] selectedTrackIds = [.. tracks.Select(track => track.SelectedTrackId).OfType<TrackId>()];
        // Tracks that were picked from other releases say nothing about which release this is.
        if (selectedTrackIds.Length == 0 || selectedTrackIds.Length >= tracks.Length ||
            tracks.Any(track => track.IsWithoutFile))
        {
            return null;
        }

        HashSet<TrackId> selectedTrackIdSet = [.. selectedTrackIds];
        Release[] candidates = await context.Releases
            .Include(release => release.Tracklist)
            .Where(release => release.CollectionId == collectionId && release.Summary.Title == draft.Title)
            .ToArrayAsync(cancellationToken);

        return candidates
            .Where(release =>
            {
                TrackId[] linkedTrackIds =
                [
                    .. release.Tracklist
                        .Select(track => track.TrackId)
                        .OfType<TrackId>()
                ];

                return linkedTrackIds.Length == selectedTrackIdSet.Count &&
                    linkedTrackIds.All(selectedTrackIdSet.Contains);
            })
            .OrderByDescending(release => release.Tracklist.Count)
            .FirstOrDefault();
    }

    private static async Task<ReleaseImportDraft?> FindDraftForUpdateAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Guid sessionId,
        Guid draftId,
        CancellationToken cancellationToken)
    {
        var typedSessionId = new ReleaseImportSessionId(sessionId);
        var typedDraftId = new ReleaseImportDraftId(draftId);

        return await context.ReleaseImportDrafts
            .Where(draft =>
                draft.CollectionId == collectionId &&
                draft.SessionId == typedSessionId &&
                draft.Id == typedDraftId)
            .SingleOrDefaultAsync(cancellationToken);
    }
}
