namespace DiscWeave.Infrastructure.Backups;

public interface IDatabaseBackupService
{
    // Throws DatabaseBackupFailedException when a backup was due but could not be written.
    Task<DatabaseBackupResult> BackupBeforeOperationAsync(DatabaseBackupReason reason, CancellationToken cancellationToken);

    Task<DatabaseBackupResult> BackupIfScheduledBackupIsDueAsync(CancellationToken cancellationToken);
}
