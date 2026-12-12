using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace DiscWeave.Infrastructure.Backups;

// Checks hourly so a backup still happens on schedule when the app is closed at the due time and reopened later.
internal sealed partial class DatabaseBackupScheduler(
    IDatabaseBackupService backups,
    TimeProvider timeProvider,
    ILogger<DatabaseBackupScheduler> logger) : BackgroundService
{
    internal static readonly TimeSpan CheckInterval = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(CheckInterval, timeProvider);
        do
        {
            try
            {
                _ = await backups.BackupIfScheduledBackupIsDueAsync(stoppingToken);
            }
            catch (DatabaseBackupFailedException exception)
            {
                LogScheduledBackupFailed(logger, exception);
            }
        }
        while (await WaitForNextCheckAsync(timer, stoppingToken));
    }

    private static async Task<bool> WaitForNextCheckAsync(PeriodicTimer timer, CancellationToken stoppingToken)
    {
        try
        {
            return await timer.WaitForNextTickAsync(stoppingToken);
        }
        catch (OperationCanceledException)
        {
            return false;
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Scheduled database backup failed; it will be retried")]
    private static partial void LogScheduledBackupFailed(ILogger logger, Exception exception);
}
