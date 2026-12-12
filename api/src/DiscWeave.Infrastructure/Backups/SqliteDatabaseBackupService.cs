using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DiscWeave.Infrastructure.Backups;

internal sealed partial class SqliteDatabaseBackupService(
    SqliteDatabaseBackupSource source,
    IOptions<DatabaseBackupOptions> options,
    TimeProvider timeProvider,
    ILogger<SqliteDatabaseBackupService> logger) : IDatabaseBackupService, IDisposable
{
    private readonly SemaphoreSlim _gate = new(1, 1);

    public async Task<DatabaseBackupResult> BackupBeforeOperationAsync(
        DatabaseBackupReason reason,
        CancellationToken cancellationToken)
    {
        if (reason == DatabaseBackupReason.Scheduled)
        {
            throw new ArgumentOutOfRangeException(nameof(reason), reason, "Use the scheduled backup entry point.");
        }

        DatabaseBackupOptions settings = options.Value;
        if (!settings.IsEnabled)
        {
            return new DatabaseBackupResult(DatabaseBackupStatus.Disabled);
        }

        await _gate.WaitAsync(cancellationToken);
        try
        {
            IReadOnlyList<DatabaseBackupFile> existing = ListBackups(settings);
            var spacing = TimeSpan.FromMinutes(settings.OperationBackupMinimumSpacingMinutes);

            return existing.Count > 0 && timeProvider.GetUtcNow() - existing[0].CreatedAt < spacing
                ? new DatabaseBackupResult(DatabaseBackupStatus.RecentBackupReused, existing[0].FilePath)
                : CreateBackup(settings, reason);
        }
        finally
        {
            _ = _gate.Release();
        }
    }

    public async Task<DatabaseBackupResult> BackupIfScheduledBackupIsDueAsync(CancellationToken cancellationToken)
    {
        DatabaseBackupOptions settings = options.Value;
        if (!settings.IsEnabled)
        {
            return new DatabaseBackupResult(DatabaseBackupStatus.Disabled);
        }

        await _gate.WaitAsync(cancellationToken);
        try
        {
            DatabaseBackupFile? newestScheduled = ListBackups(settings)
                .FirstOrDefault(file => file.IsScheduled);
            var interval = TimeSpan.FromHours(settings.ScheduledIntervalHours);

            return newestScheduled is not null && timeProvider.GetUtcNow() - newestScheduled.CreatedAt < interval
                ? new DatabaseBackupResult(DatabaseBackupStatus.NotDue, newestScheduled.FilePath)
                : CreateBackup(settings, DatabaseBackupReason.Scheduled);
        }
        finally
        {
            _ = _gate.Release();
        }
    }

    public void Dispose()
    {
        _gate.Dispose();
    }

    private DatabaseBackupResult CreateBackup(DatabaseBackupOptions settings, DatabaseBackupReason reason)
    {
        string directory = settings.Directory!;
        string filePath = Path.Combine(directory, DatabaseBackupFile.FileNameFor(timeProvider.GetUtcNow(), reason));
        string partialPath = filePath + ".partial";

        try
        {
            _ = Directory.CreateDirectory(directory);
            CopyDatabase(partialPath);
            File.Move(partialPath, filePath, overwrite: false);
        }
        catch (Exception exception) when (exception is SqliteException or IOException or UnauthorizedAccessException)
        {
            _ = TryDelete(partialPath);
            LogBackupFailed(logger, exception, reason);
            throw new DatabaseBackupFailedException("The database backup could not be written.", exception);
        }

        LogBackupWritten(logger, reason, filePath);
        try
        {
            Prune(settings);
        }
        catch (DatabaseBackupFailedException)
        {
            // The new backup is already written; pruning is retried after the next backup.
        }

        return new DatabaseBackupResult(DatabaseBackupStatus.Created, filePath);
    }

    private void CopyDatabase(string destinationPath)
    {
        // The SQLite online backup API takes a consistent snapshot while the app keeps its own connections open.
        using var sourceConnection = new SqliteConnection(source.ReadOnlyConnectionString);
        using var destinationConnection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = destinationPath,
            Mode = SqliteOpenMode.ReadWriteCreate,
            Pooling = false,
        }.ToString());
        sourceConnection.Open();
        destinationConnection.Open();
        sourceConnection.BackupDatabase(destinationConnection);
    }

    private IReadOnlyList<DatabaseBackupFile> ListBackups(DatabaseBackupOptions settings)
    {
        try
        {
            return DatabaseBackupFile.List(settings.Directory!);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            LogBackupDirectoryUnreadable(logger, exception, settings.Directory!);
            throw new DatabaseBackupFailedException("The database backup directory could not be read.", exception);
        }
    }

    private void Prune(DatabaseBackupOptions settings)
    {
        IReadOnlyList<DatabaseBackupFile> files = ListBackups(settings);
        IEnumerable<DatabaseBackupFile> expired = files.Where(file => file.IsScheduled)
            .Skip(settings.ScheduledRetentionCount)
            .Concat(files.Where(file => !file.IsScheduled).Skip(settings.OperationRetentionCount));
        foreach (DatabaseBackupFile file in expired)
        {
            if (!TryDelete(file.FilePath))
            {
                LogExpiredBackupNotRemoved(logger, file.FilePath);
            }
        }
    }

    private static bool TryDelete(string filePath)
    {
        try
        {
            File.Delete(filePath);
            return true;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Database backup {Reason} failed")]
    private static partial void LogBackupFailed(ILogger logger, Exception exception, DatabaseBackupReason reason);

    [LoggerMessage(Level = LogLevel.Information, Message = "Database backup {Reason} written to {BackupPath}")]
    private static partial void LogBackupWritten(ILogger logger, DatabaseBackupReason reason, string backupPath);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Expired database backup {BackupPath} could not be removed")]
    private static partial void LogExpiredBackupNotRemoved(ILogger logger, string backupPath);

    [LoggerMessage(Level = LogLevel.Error, Message = "Database backup directory {BackupDirectory} could not be read")]
    private static partial void LogBackupDirectoryUnreadable(ILogger logger, Exception exception, string backupDirectory);
}
