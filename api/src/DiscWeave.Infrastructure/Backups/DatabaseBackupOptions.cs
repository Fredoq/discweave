namespace DiscWeave.Infrastructure.Backups;

public sealed class DatabaseBackupOptions
{
    public const string SectionName = "DiscWeave:Backups";

    // Empty means backups are off. Local desktop mode points this at the data directory's backups folder.
    public string? Directory { get; set; }

    public int ScheduledIntervalHours { get; set; } = 24;

    public int ScheduledRetentionCount { get; set; } = 7;

    public int OperationRetentionCount { get; set; } = 10;

    // A burst of destructive operations shares the backup taken before the first one.
    public int OperationBackupMinimumSpacingMinutes { get; set; } = 5;

    public bool IsEnabled => !string.IsNullOrWhiteSpace(Directory);

    internal static bool IsValid(DatabaseBackupOptions options)
    {
        return options.ScheduledIntervalHours is >= 1 and <= 24 * 30 &&
            options.ScheduledRetentionCount is >= 1 and <= 365 &&
            options.OperationRetentionCount is >= 1 and <= 365 &&
            options.OperationBackupMinimumSpacingMinutes is >= 0 and <= 24 * 60;
    }
}
