using DiscWeave.Infrastructure.Backups;
using DiscWeave.Application.Errors;
using DiscWeave.Application.Persistence;
using DiscWeave.Application.Security;
using DiscWeave.Api.Features.Labels;
using DiscWeave.Api.Http;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Exports;

public static partial class ExportsEndpointRouteBuilderExtensions
{
    private const string RestoreConfirmationHeader = "X-DiscWeave-Confirm-Restore";
    private const string RestoreConfirmationValue = "restore-empty-collection";

    private static async Task<IResult> RestoreJsonAsync(
        ExportSnapshotResponse snapshot,
        HttpRequest request,
        ICurrentCollection currentCollection,
        [AsParameters] JsonRestoreServices services,
        CancellationToken cancellationToken)
    {
        (DiscWeaveDbContext context, IUnitOfWork unitOfWork, IDatabaseBackupService backups, FollowedLabelsStore followedLabels) = services;

        if (!request.Headers.TryGetValue(RestoreConfirmationHeader, out Microsoft.Extensions.Primitives.StringValues confirmation) ||
            !confirmation.Contains(RestoreConfirmationValue, StringComparer.Ordinal))
        {
            return EndpointErrors.BadRequest("export_restore.confirmation_required", "Restore confirmation is required");
        }

        if (snapshot.FormatVersion is < MinimumSupportedRestoreFormatVersion or > CurrentFormatVersion)
        {
            return EndpointErrors.BadRequest("export_restore.format_version_unsupported", "Export format version is not supported");
        }

        IResult? backupFailure = await PreOperationBackup.EnsureAsync(backups, DatabaseBackupReason.BeforeJsonRestore, cancellationToken);
        if (backupFailure is not null)
        {
            return backupFailure;
        }

        CollectionId collectionId = currentCollection.CollectionId;
        await using Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction transaction =
            await context.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, cancellationToken);

        if (!await IsCollectionEmptyForRestoreAsync(context, collectionId, cancellationToken))
        {
            await transaction.RollbackAsync(cancellationToken);
            return EndpointErrors.Conflict("export_restore.collection_not_empty", "JSON restore requires an empty collection");
        }

        try
        {
            await ReplaceCollectionDefaultsAsync(context, collectionId, cancellationToken);
            RestoreDictionaries(context, collectionId, snapshot.Dictionaries);
            RestoreRatingCriteria(context, collectionId, snapshot.RatingCriteria);
            RestoreImportPatterns(context, collectionId, snapshot.ImportPatterns);
            RestoreNamingProfiles(context, collectionId, snapshot.NamingProfiles);
            RestoreTagRoleMappings(context, collectionId, snapshot.TagRoleMappings);
            RestoreTrackStackSettings(context, collectionId, snapshot.TrackStackSettings);
            RestoreTrackRelationParserRules(context, collectionId, snapshot.TrackRelationParserRules);
            ArtistLookup artists = RestoreArtists(context, collectionId, snapshot.Artists);
            RestoreLabels(context, collectionId, snapshot.Labels);
            RestoreTracks(context, collectionId, snapshot.Tracks);
            RestoreReleases(context, collectionId, snapshot.Releases);
            RestoreReleaseNamingOverrides(context, collectionId, snapshot.ReleaseNamingOverrides);
            RestoreOwnedItems(context, collectionId, snapshot.OwnedItems);
            RestoreLocalAudioFiles(context, collectionId, snapshot.LocalAudioFiles);
            RestoreDigitalTrackFileLinks(context, collectionId, snapshot.DigitalTrackFileLinks);
            RestoreCredits(context, collectionId, snapshot.Credits, artists);
            RestoreArtistRelations(context, collectionId, snapshot.ArtistRelations);
            RestoreTrackRelations(context, collectionId, snapshot.TrackRelations);
            RestorePlaylists(context, collectionId, snapshot.Playlists);
            RestoreRatings(context, collectionId, snapshot.Ratings, snapshot.FormatVersion);

            _ = await unitOfWork.SaveChangesAsync(cancellationToken);
            // Written before the commit so a storage failure leaves the collection empty and the restore repeatable.
            await RestoreFollowedLabelsAsync(followedLabels, collectionId, snapshot, cancellationToken);
            await transaction.CommitAsync(cancellationToken);

            return Results.Ok(ToRestoreResponse(snapshot));
        }
        catch (Exception exception) when (IsSnapshotInvalid(exception))
        {
            await transaction.RollbackAsync(cancellationToken);
            return EndpointErrors.BadRequest("export_restore.snapshot_invalid", "Export snapshot is invalid");
        }
        catch (Exception exception) when (FollowedLabelsStore.IsStorageFailure(exception))
        {
            await transaction.RollbackAsync(cancellationToken);
            return LabelsEndpointRouteBuilderExtensions.FollowedLabelsUnavailable();
        }
    }

    private static Task RestoreFollowedLabelsAsync(
        FollowedLabelsStore followedLabels,
        CollectionId collectionId,
        ExportSnapshotResponse snapshot,
        CancellationToken cancellationToken)
    {
        var restoredIds = snapshot.Labels.Select(label => label.Id).ToHashSet();
        return followedLabels.ReplaceAsync(
            collectionId,
            snapshot.FollowedLabels.Where(label => restoredIds.Contains(label.Id)).Select(label => new LabelId(label.Id)),
            cancellationToken);
    }

    private static async Task<bool> IsCollectionEmptyForRestoreAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        CancellationToken cancellationToken)
    {
        return !await context.Artists.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.Labels.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.Releases.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.Tracks.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.OwnedItems.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.LocalAudioFiles.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.DigitalTrackFileLinks.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.Playlists.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.Credits.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.ArtistRelations.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.TrackRelations.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.TrackStackSettings.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.ReleaseImportSessions.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.ReleaseImportDrafts.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.ReleaseImportDraftTracks.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.NamingProfiles.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.TagRoleMappings.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken) &&
            !await context.RatingValues.AnyAsync(entity => entity.CollectionId == collectionId, cancellationToken);
    }

    private static async Task ReplaceCollectionDefaultsAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        CancellationToken cancellationToken)
    {
        _ = await context.CollectionDictionaryEntries
            .Where(entity => entity.CollectionId == collectionId)
            .ExecuteDeleteAsync(cancellationToken);
        _ = await context.ImportPatterns
            .Where(entity => entity.CollectionId == collectionId)
            .ExecuteDeleteAsync(cancellationToken);
        _ = await context.RatingCriteria
            .Where(entity => entity.CollectionId == collectionId)
            .ExecuteDeleteAsync(cancellationToken);
        _ = await context.NamingProfiles
            .Where(entity => entity.CollectionId == collectionId)
            .ExecuteDeleteAsync(cancellationToken);
        _ = await context.TagRoleMappings
            .Where(entity => entity.CollectionId == collectionId)
            .ExecuteDeleteAsync(cancellationToken);
        _ = await context.TrackRelationParserRules
            .Where(entity => entity.CollectionId == collectionId)
            .ExecuteDeleteAsync(cancellationToken);
        _ = await context.TrackStackSettings
            .Where(entity => entity.CollectionId == collectionId)
            .ExecuteDeleteAsync(cancellationToken);
    }

    private static ExportRestoreResponse ToRestoreResponse(ExportSnapshotResponse snapshot)
    {
        return new ExportRestoreResponse(
            true,
            snapshot.FormatVersion,
            snapshot.Artists.Count,
            snapshot.Labels.Count,
            snapshot.Releases.Count,
            snapshot.Tracks.Count,
            snapshot.OwnedItems.Count,
            snapshot.LocalAudioFiles.Count,
            snapshot.DigitalTrackFileLinks.Count,
            snapshot.Playlists.Count,
            snapshot.Credits.Count,
            snapshot.ArtistRelations.Count,
            snapshot.TrackRelations.Count,
            snapshot.Dictionaries.Count,
            snapshot.ImportPatterns.Count,
            snapshot.NamingProfiles.Count,
            snapshot.TagRoleMappings.Count,
            snapshot.TrackStackSettings is null ? 0 : 1,
            snapshot.TrackRelationParserRules.Count,
            snapshot.ReleaseNamingOverrides.Count,
            snapshot.RatingCriteria.Count,
            snapshot.Ratings.Count);
    }

    private static bool IsSnapshotInvalid(Exception exception)
    {
        return exception is DomainException or ReferencedResourceMissingException or ResourceConflictException;
    }
}
