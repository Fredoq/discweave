namespace DiscWeave.Infrastructure.Backups;

public sealed class DatabaseBackupFailedException : Exception
{
    public DatabaseBackupFailedException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
