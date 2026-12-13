using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DiscWeave.Infrastructure.Backups;

internal sealed partial class SqliteDatabaseBackupService : IDatabaseBackupService, IDisposable
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly SqliteDatabaseBackupSource _source;
    private readonly IOptions<DatabaseBackupOptions> _options;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<SqliteDatabaseBackupService> _logger;

    public SqliteDatabaseBackupService(
        SqliteDatabaseBackupSource source,
        IOptions<DatabaseBackupOptions> options,
        TimeProvider timeProvider,
        ILogger<SqliteDatabaseBackupService> logger)
    {
        _source = source;
        _options = options;
        _timeProvider = timeProvider;
        _logger = logger;
    }

    public async Task<DatabaseBackupResult> BackupBeforeOperationAsync(
        DatabaseBackupReason reason,
        CancellationToken cancellationToken)
    {
        if (reason == DatabaseBackupReason.Scheduled)
        {
            throw new ArgumentOutOfRangeException(nameof(reason), reason, "Use the scheduled backup entry point");
        }

        DatabaseBackupOptions settings = _options.Value;
        if (!settings.IsEnabled)
        {
            return new DatabaseBackupResult(DatabaseBackupStatus.Disabled);
        }

        await _gate.WaitAsync(cancellationToken);
        try
        {
            DatabaseBackupFile? recent = NewestNotAfterNow(ListBackups(settings), scheduledOnly: false);
            var spacing = TimeSpan.FromMinutes(settings.OperationBackupMinimumSpacingMinutes);

            return recent is not null && _timeProvider.GetUtcNow() - recent.CreatedAt < spacing
                ? new DatabaseBackupResult(DatabaseBackupStatus.RecentBackupReused, recent.FilePath)
                : CreateBackup(settings, reason, cancellationToken);
        }
        finally
        {
            _ = _gate.Release();
        }
    }

    public async Task<DatabaseBackupResult> BackupIfScheduledBackupIsDueAsync(CancellationToken cancellationToken)
    {
        DatabaseBackupOptions settings = _options.Value;
        if (!settings.IsEnabled)
        {
            return new DatabaseBackupResult(DatabaseBackupStatus.Disabled);
        }

        await _gate.WaitAsync(cancellationToken);
        try
        {
            DatabaseBackupFile? newestScheduled = NewestNotAfterNow(ListBackups(settings), scheduledOnly: true);
            var interval = TimeSpan.FromHours(settings.ScheduledIntervalHours);

            return newestScheduled is not null && _timeProvider.GetUtcNow() - newestScheduled.CreatedAt < interval
                ? new DatabaseBackupResult(DatabaseBackupStatus.NotDue, newestScheduled.FilePath)
                : CreateBackup(settings, DatabaseBackupReason.Scheduled, cancellationToken);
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

    // A backup stamped later than now (the clock moved back) never counts as fresh.
    private DatabaseBackupFile? NewestNotAfterNow(IReadOnlyList<DatabaseBackupFile> files, bool scheduledOnly)
    {
        DateTimeOffset now = _timeProvider.GetUtcNow();

        return files.FirstOrDefault(file => file.CreatedAt <= now && (!scheduledOnly || file.IsScheduled));
    }

    private DatabaseBackupResult CreateBackup(
        DatabaseBackupOptions settings,
        DatabaseBackupReason reason,
        CancellationToken cancellationToken)
    {
        string directory = settings.Directory!;
        string filePath = Path.Combine(directory, DatabaseBackupFile.FileNameFor(_timeProvider.GetUtcNow(), reason));
        string partialPath = filePath + ".partial";

        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            _ = Directory.CreateDirectory(directory);
            CopyDatabase(partialPath);

            // The SQLite copy itself cannot be interrupted; a request cancelled during it publishes nothing.
            cancellationToken.ThrowIfCancellationRequested();
            File.Move(partialPath, filePath, overwrite: false);
        }
        catch (OperationCanceledException)
        {
            _ = TryDelete(partialPath);
            throw;
        }
        catch (Exception exception) when (exception is SqliteException or IOException or UnauthorizedAccessException)
        {
            _ = TryDelete(partialPath);
            LogBackupFailed(_logger, exception, reason);
            throw new DatabaseBackupFailedException("The database backup could not be written", exception);
        }

        LogBackupWritten(_logger, reason, filePath);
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
        using var sourceConnection = new SqliteConnection(_source.ReadOnlyConnectionString);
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
            LogBackupDirectoryUnreadable(_logger, exception, settings.Directory!);
            throw new DatabaseBackupFailedException("The database backup directory could not be read", exception);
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
                LogExpiredBackupNotRemoved(_logger, file.FilePath);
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
