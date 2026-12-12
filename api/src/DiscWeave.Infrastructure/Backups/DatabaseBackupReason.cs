namespace DiscWeave.Infrastructure.Backups;

public enum DatabaseBackupReason
{
    Scheduled,
    BeforeJsonRestore,
    BeforeImportSessionDelete,
    BeforeArtistDelete,
    BeforeReleaseDelete,
}

internal static class DatabaseBackupReasonCodes
{
    public static string ToCode(this DatabaseBackupReason reason)
    {
        return reason switch
        {
            DatabaseBackupReason.Scheduled => "scheduled",
            DatabaseBackupReason.BeforeJsonRestore => "before-json-restore",
            DatabaseBackupReason.BeforeImportSessionDelete => "before-import-session-delete",
            DatabaseBackupReason.BeforeArtistDelete => "before-artist-delete",
            DatabaseBackupReason.BeforeReleaseDelete => "before-release-delete",
            _ => throw new ArgumentOutOfRangeException(nameof(reason), reason, "Unknown database backup reason."),
        };
    }
}
