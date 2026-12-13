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
        if (string.IsNullOrWhiteSpace(settings.Directory))
        {
            return new DatabaseBackupResult(DatabaseBackupStatus.Disabled);
        }

        string directory = settings.Directory;

        await _gate.WaitAsync(cancellationToken);
        try
        {
            DatabaseBackupFile? recent = NewestNotAfterNow(ListBackups(directory), scheduledOnly: false);
            var spacing = TimeSpan.FromMinutes(settings.OperationBackupMinimumSpacingMinutes);

            return recent is not null && _timeProvider.GetUtcNow() - recent.CreatedAt < spacing
                ? new DatabaseBackupResult(DatabaseBackupStatus.RecentBackupReused, recent.FilePath)
                : await CreateBackupAsync(directory, settings, reason, cancellationToken);
        }
        finally
        {
            _ = _gate.Release();
        }
    }

    public async Task<DatabaseBackupResult> BackupIfScheduledBackupIsDueAsync(CancellationToken cancellationToken)
    {
        DatabaseBackupOptions settings = _options.Value;
        if (string.IsNullOrWhiteSpace(settings.Directory))
        {
            return new DatabaseBackupResult(DatabaseBackupStatus.Disabled);
        }

        string directory = settings.Directory;

        await _gate.WaitAsync(cancellationToken);
        try
        {
            DatabaseBackupFile? newestScheduled = NewestNotAfterNow(ListBackups(directory), scheduledOnly: true);
            var interval = TimeSpan.FromHours(settings.ScheduledIntervalHours);

            return newestScheduled is not null && _timeProvider.GetUtcNow() - newestScheduled.CreatedAt < interval
                ? new DatabaseBackupResult(DatabaseBackupStatus.NotDue, newestScheduled.FilePath)
                : await CreateBackupAsync(directory, settings, DatabaseBackupReason.Scheduled, cancellationToken);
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

    private async Task<DatabaseBackupResult> CreateBackupAsync(
        string directory,
        DatabaseBackupOptions settings,
        DatabaseBackupReason reason,
        CancellationToken cancellationToken)
    {
        string filePath = Path.Combine(directory, DatabaseBackupFile.FileNameFor(_timeProvider.GetUtcNow(), reason));
        string partialPath = filePath + ".partial";

        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            _ = Directory.CreateDirectory(directory);
            await CopyDatabaseAsync(partialPath, cancellationToken);
            cancellationToken.ThrowIfCancellationRequested();
            File.Move(partialPath, filePath, overwrite: false);
        }
        catch (OperationCanceledException)
        {
            _ = TryDelete(partialPath);
            throw;
        }
        catch (SqliteException exception) when (cancellationToken.IsCancellationRequested)
        {
            // An interrupted VACUUM INTO reports SQLITE_INTERRUPT rather than a cancellation.
            _ = TryDelete(partialPath);
            throw new OperationCanceledException("The database backup was cancelled", exception, cancellationToken);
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
            Prune(directory, settings);
        }
        catch (DatabaseBackupFailedException)
        {
            // The new backup is already written; pruning is retried after the next backup.
        }

        return new DatabaseBackupResult(DatabaseBackupStatus.Created, filePath);
    }

    private async Task CopyDatabaseAsync(string destinationPath, CancellationToken cancellationToken)
    {
        // VACUUM INTO writes a consistent snapshot while the app keeps its own connections open, and
        // cancellation interrupts it through sqlite3_interrupt.
        await using var connection = new SqliteConnection(_source.ReadOnlyConnectionString);
        await connection.OpenAsync(cancellationToken);
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "VACUUM INTO $destination";
        _ = command.Parameters.AddWithValue("$destination", destinationPath);
        await using CancellationTokenRegistration interrupt = cancellationToken.Register(
            () => SQLitePCL.raw.sqlite3_interrupt(connection.Handle));
        _ = await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private IReadOnlyList<DatabaseBackupFile> ListBackups(string directory)
    {
        try
        {
            return DatabaseBackupFile.List(directory);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            LogBackupDirectoryUnreadable(_logger, exception, directory);
            throw new DatabaseBackupFailedException("The database backup directory could not be read", exception);
        }
    }

    private void Prune(string directory, DatabaseBackupOptions settings)
    {
        IReadOnlyList<DatabaseBackupFile> files = ListBackups(directory);
        IEnumerable<DatabaseBackupFile> expired = files.Where(file => file.IsScheduled)
            .Skip(settings.ScheduledRetentionCount)
            .Concat(files.Where(file => !file.IsScheduled).Skip(settings.OperationRetentionCount));
        foreach (string undeletedPath in expired.Select(file => file.FilePath).Where(path => !TryDelete(path)))
        {
            LogExpiredBackupNotRemoved(_logger, undeletedPath);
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
