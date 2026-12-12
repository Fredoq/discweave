namespace DiscWeave.Infrastructure.Backups;

public interface IDatabaseBackupService
{
    // Throws DatabaseBackupFailedException when a backup was due but could not be written.
    Task<DatabaseBackupResult> BackupBeforeOperationAsync(DatabaseBackupReason reason, CancellationToken cancellationToken);

    Task<DatabaseBackupResult> BackupIfScheduledBackupIsDueAsync(CancellationToken cancellationToken);
}

public enum DatabaseBackupStatus
{
    Created,
    RecentBackupReused,
    NotDue,
    Disabled,
}

public sealed record DatabaseBackupResult(DatabaseBackupStatus Status, string? FilePath = null);

public sealed class DatabaseBackupFailedException(string message, Exception innerException)
    : Exception(message, innerException);
