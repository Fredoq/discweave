namespace DiscWeave.Infrastructure.Backups;

public enum DatabaseBackupStatus
{
    Created,
    RecentBackupReused,
    NotDue,
    Disabled,
}
