namespace DiscWeave.Infrastructure.Backups;

public sealed record DatabaseBackupResult
{
    public DatabaseBackupResult(DatabaseBackupStatus status, string? filePath = null)
    {
        Status = status;
        FilePath = filePath;
    }

    public DatabaseBackupStatus Status { get; }

    public string? FilePath { get; }
}
