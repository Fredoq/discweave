using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportConfirmationPreflightService
{
    private static async Task<PreflightTarget> LoadPreflightTargetAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportDraft draft,
        ReleaseImportDraftTrack[] includedTracks,
        WantedReleaseTarget? wantedRelease,
        bool isBlocked,
        CancellationToken cancellationToken)
    {
        if (isBlocked)
        {
            return new PreflightTarget(
                OutcomeBlocked,
                null,
                null,
                draft.SourceKind == ReleaseImportSourceKind.LocalFiles);
        }

        if (wantedRelease is not null)
        {
            TrackId?[] trackIds =
            [
                .. wantedRelease.Release.Tracklist.Select(row => row.TrackId),
                .. includedTracks.Select(track => track.SelectedTrackId)
            ];
            return new PreflightTarget(
                OutcomeWantedRelease,
                wantedRelease.Release,
                await FindDigitalOwnedItemAsync(context, collectionId, wantedRelease.Release.Id, cancellationToken),
                PlansLocalFileWork: true,
                wantedRelease,
                ChangesTracklist: includedTracks.Any(track => wantedRelease.KeptRow(track) is null),
                LinkedFiles: await LinkedTrackFiles.LoadAsync(context, collectionId, trackIds, cancellationToken));
        }

        Release? exactDuplicate = await ReleaseImportConfirmationService.FindExistingReleaseForSelectedTracksAsync(
            context,
            collectionId,
            draft,
            includedTracks,
            cancellationToken);
        Release? partialDuplicate = exactDuplicate is null
            ? await ReleaseImportConfirmationService.FindPartialDuplicateReleaseAsync(
                context,
                collectionId,
                draft,
                includedTracks,
                cancellationToken)
            : null;
        Release? targetRelease = exactDuplicate ?? partialDuplicate;
        OwnedItem? digitalOwnedItem = targetRelease is null || draft.SourceKind != ReleaseImportSourceKind.LocalFiles
            ? null
            : await FindDigitalOwnedItemAsync(context, collectionId, targetRelease.Id, cancellationToken);

        return new PreflightTarget(
            Outcome(exactDuplicate, partialDuplicate, false),
            targetRelease,
            digitalOwnedItem,
            draft.SourceKind == ReleaseImportSourceKind.LocalFiles,
            LinkedFiles: includedTracks.Any(track => track.IsWithoutFile)
                ? await LinkedTrackFiles.LoadAsync(
                    context, collectionId, [.. includedTracks.Select(track => track.SelectedTrackId)], cancellationToken)
                : null);
    }
}
