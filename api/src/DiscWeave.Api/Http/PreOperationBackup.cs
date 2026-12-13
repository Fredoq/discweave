using DiscWeave.Infrastructure.Backups;

namespace DiscWeave.Api.Http;

public static class PreOperationBackup
{
    // Returns an error result when the operation must not run because its safety backup failed.
    public static async Task<IResult?> EnsureAsync(
        IDatabaseBackupService backups,
        DatabaseBackupReason reason,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(backups);

        try
        {
            _ = await backups.BackupBeforeOperationAsync(reason, cancellationToken);
            return null;
        }
        catch (DatabaseBackupFailedException)
        {
            return Results.Json(
                new ErrorResponse("backup.failed", "A safety backup could not be created, so nothing was changed"),
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }
    }
}
