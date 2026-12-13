namespace DiscWeave.Infrastructure.Backups;

public enum DatabaseBackupReason
{
    Scheduled,
    BeforeJsonRestore,
    BeforeImportSessionDelete,
    BeforeArtistDelete,
    BeforeReleaseDelete,
}
