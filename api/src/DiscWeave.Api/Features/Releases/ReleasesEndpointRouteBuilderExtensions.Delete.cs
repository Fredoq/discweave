using DiscWeave.Infrastructure.Backups;
using DiscWeave.Api.Http;
using DiscWeave.Application.Catalog.Releases;
using DiscWeave.Application.Errors;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.Ratings;
using DiscWeave.Domain.Relations;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Releases;

public static partial class ReleasesEndpointRouteBuilderExtensions
{
    private static async Task<IResult> DeleteReleaseAsync(
        Guid releaseId,
        HttpRequest request,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        IReleaseCoverStorage coverStorage,
        IDatabaseBackupService backups,
        CancellationToken cancellationToken)
    {
        if (!DeleteConfirmation.Matches(request, "release", releaseId))
        {
            return EndpointErrors.DeleteConfirmationRequired();
        }

        await using IAsyncDisposable mutationLock = await ReleaseMutationLock.AcquireAsync(
            currentCollection.CollectionId, releaseId, cancellationToken);
        Release? release = await context.Releases.SingleOrDefaultAsync(
            entity => entity.CollectionId == currentCollection.CollectionId && entity.Id == new ReleaseId(releaseId),
            cancellationToken);
        if (release is null)
        {
            return EndpointErrors.NotFound("release.not_found", "Release was not found");
        }

        IResult? backupFailure = await PreOperationBackup.EnsureAsync(backups, DatabaseBackupReason.BeforeReleaseDelete, cancellationToken);
        if (backupFailure is not null)
        {
            return backupFailure;
        }

        await using Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction transaction =
            await context.Database.BeginTransactionAsync(cancellationToken);

        try
        {
            CoverImage? coverImage = TryGetCoverImage(release);
            TrackId[] linkedTrackIds =
            [
                .. release.Tracklist
                    .Select(track => track.TrackId)
                    .OfType<TrackId>()
                    .Distinct()
            ];
            Credit[] collectionCredits = await context.Credits
                .Where(credit => credit.CollectionId == currentCollection.CollectionId)
                .ToArrayAsync(cancellationToken);
            Credit[] releaseCredits =
                [.. collectionCredits.Where(credit => credit.Target is ReleaseCreditTarget target && target.ReleaseId == release.Id)];
            OwnedItem[] releaseOwnedItems = await context.OwnedItems
                .Where(item =>
                    item.CollectionId == currentCollection.CollectionId &&
                    EF.Property<ReleaseId>(item, "_releaseId") == release.Id)
                .ToArrayAsync(cancellationToken);

            TrackId[] removableTrackIds = linkedTrackIds.Length == 0
                ? []
                : await FindUnusedReleaseTrackIdsAsync(release, linkedTrackIds, context, currentCollection.CollectionId, cancellationToken);
            Credit[] removableTrackCredits =
                [.. collectionCredits.Where(credit => credit.Target is TrackCreditTarget target && removableTrackIds.Contains(target.TrackId))];
            Track[] removableTracks = removableTrackIds.Length == 0
                ? []
                : await context.Tracks
                    .Where(track => track.CollectionId == currentCollection.CollectionId && removableTrackIds.Contains(track.Id))
                    .ToArrayAsync(cancellationToken);

            TrackId?[] ratedTrackIds = [.. removableTrackIds.Select(trackId => (TrackId?)trackId)];
            RatingValue[] removableRatings = await context.RatingValues
                .Where(rating =>
                    rating.CollectionId == currentCollection.CollectionId &&
                    (EF.Property<ReleaseId?>(rating, "_targetReleaseId") == release.Id ||
                        ratedTrackIds.Contains(EF.Property<TrackId?>(rating, "_targetTrackId"))))
                .ToArrayAsync(cancellationToken);

            context.RatingValues.RemoveRange(removableRatings);
            context.Credits.RemoveRange(releaseCredits);
            context.Credits.RemoveRange(removableTrackCredits);
            context.OwnedItems.RemoveRange(releaseOwnedItems);
            release.ReplaceTracklist([]);
            _ = context.Releases.Remove(release);
            context.Tracks.RemoveRange(removableTracks);

            _ = await context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            if (coverImage is not null)
            {
                await DeleteObsoleteCoverAsync(coverStorage, coverImage.StorageKey);
            }

            return Results.NoContent();
        }
        catch (ResourceHasDependentsException)
        {
            return EndpointErrors.Conflict(
                "release.delete_conflict",
                "Release was not deleted because other records, such as a playlist or an import draft, still use it or its tracks");
        }
    }

    private static async Task<TrackId[]> FindUnusedReleaseTrackIdsAsync(
        Release release,
        IReadOnlyCollection<TrackId> linkedTrackIds,
        DiscWeaveDbContext context,
        CollectionId collectionId,
        CancellationToken cancellationToken)
    {
        Release[] collectionReleases = await context.Releases
            .Where(candidate => candidate.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        var trackIdsLinkedToOtherReleases = collectionReleases
            .Where(candidate => candidate.Id != release.Id)
            .SelectMany(candidate => candidate.Tracklist)
            .Select(releaseTrack => releaseTrack.TrackId)
            .ToHashSet();
        TrackRelation[] relations = await context.TrackRelations
            .Where(relation =>
                relation.CollectionId == collectionId &&
                (linkedTrackIds.Contains(relation.SourceTrackId) || linkedTrackIds.Contains(relation.TargetTrackId)))
            .ToArrayAsync(cancellationToken);
        var trackIdsWithRelations = relations
            .SelectMany(relation => new[] { relation.SourceTrackId, relation.TargetTrackId })
            .ToHashSet();
        return
        [
            .. linkedTrackIds.Where(trackId =>
                !trackIdsLinkedToOtherReleases.Contains(trackId) &&
                !trackIdsWithRelations.Contains(trackId))
        ];
    }
}
