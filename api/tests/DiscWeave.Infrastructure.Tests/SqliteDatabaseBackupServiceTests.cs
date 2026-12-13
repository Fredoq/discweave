using DiscWeave.Infrastructure.Backups;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace DiscWeave.Infrastructure.Tests;

public sealed class SqliteDatabaseBackupServiceTests : IDisposable
{
    private static readonly TimeSpan TestTimeout = TimeSpan.FromSeconds(30);
    private readonly string _root = Path.Combine(Path.GetTempPath(), $"discweave-backup-{Guid.CreateVersion7():N}");
    private readonly CancellationTokenSource _deadline = new(TestTimeout);
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(2026, 12, 12, 9, 0, 0, TimeSpan.Zero));

    public SqliteDatabaseBackupServiceTests()
    {
        _ = Directory.CreateDirectory(_root);
    }

    private string DatabasePath => Path.Combine(_root, "discweave.sqlite");

    private string BackupDirectory => Path.Combine(_root, "backups");

    public void Dispose()
    {
        _deadline.Dispose();
        SqliteConnection.ClearAllPools();
        Directory.Delete(_root, recursive: true);
    }

    [Fact(DisplayName = "A scheduled backup is a readable copy of the database")]
    public async Task A_scheduled_backup_is_a_readable_copy_of_the_database()
    {
        await CreateSourceDatabaseAsync("Closer").WaitAsync(TestTimeout);
        using SqliteDatabaseBackupService service = CreateService();

        DatabaseBackupResult result = await service.BackupIfScheduledBackupIsDueAsync(_deadline.Token).WaitAsync(TestTimeout);

        Assert.Equal(DatabaseBackupStatus.Created, result.Status);
        Assert.Equal("discweave-20261212T090000000Z-scheduled.sqlite", Path.GetFileName(result.FilePath));
        Assert.Equal(["Closer"], await ReadTitlesAsync(result.FilePath!).WaitAsync(TestTimeout));
        Assert.False(File.Exists(result.FilePath + ".partial"));
    }

    [Fact(DisplayName = "A scheduled backup is taken again only after the interval has passed")]
    public async Task A_scheduled_backup_is_taken_again_only_after_the_interval_has_passed()
    {
        await CreateSourceDatabaseAsync("Closer").WaitAsync(TestTimeout);
        using SqliteDatabaseBackupService service = CreateService();
        _ = await service.BackupIfScheduledBackupIsDueAsync(_deadline.Token).WaitAsync(TestTimeout);

        _time.Advance(TimeSpan.FromHours(23));
        DatabaseBackupResult early = await service.BackupIfScheduledBackupIsDueAsync(_deadline.Token).WaitAsync(TestTimeout);
        _time.Advance(TimeSpan.FromHours(1));
        DatabaseBackupResult due = await service.BackupIfScheduledBackupIsDueAsync(_deadline.Token).WaitAsync(TestTimeout);

        Assert.Equal(DatabaseBackupStatus.NotDue, early.Status);
        Assert.Equal(DatabaseBackupStatus.Created, due.Status);
        Assert.Equal(2, Directory.GetFiles(BackupDirectory).Length);
    }

    [Fact(DisplayName = "Operations close together share the backup taken before the first one")]
    public async Task Operations_close_together_share_the_backup_taken_before_the_first_one()
    {
        await CreateSourceDatabaseAsync("Closer").WaitAsync(TestTimeout);
        using SqliteDatabaseBackupService service = CreateService();

        DatabaseBackupResult first = await service.BackupBeforeOperationAsync(DatabaseBackupReason.BeforeReleaseDelete, _deadline.Token).WaitAsync(TestTimeout);
        _time.Advance(TimeSpan.FromMinutes(4));
        DatabaseBackupResult second = await service.BackupBeforeOperationAsync(DatabaseBackupReason.BeforeArtistDelete, _deadline.Token).WaitAsync(TestTimeout);
        _time.Advance(TimeSpan.FromMinutes(1));
        DatabaseBackupResult third = await service.BackupBeforeOperationAsync(DatabaseBackupReason.BeforeArtistDelete, _deadline.Token).WaitAsync(TestTimeout);

        Assert.Equal(DatabaseBackupStatus.Created, first.Status);
        Assert.EndsWith("-before-release-delete.sqlite", first.FilePath, StringComparison.Ordinal);
        Assert.Equal(DatabaseBackupStatus.RecentBackupReused, second.Status);
        Assert.Equal(first.FilePath, second.FilePath);
        Assert.Equal(DatabaseBackupStatus.Created, third.Status);
    }

    [Fact(DisplayName = "Old backups beyond the retention count are removed separately for scheduled and operation backups")]
    public async Task Old_backups_beyond_the_retention_count_are_removed_separately_for_scheduled_and_operation_backups()
    {
        await CreateSourceDatabaseAsync("Closer").WaitAsync(TestTimeout);
        using SqliteDatabaseBackupService service = CreateService(new DatabaseBackupOptions
        {
            Directory = BackupDirectory,
            ScheduledRetentionCount = 2,
            OperationRetentionCount = 1,
        });

        for (int day = 0; day < 4; day++)
        {
            _ = await service.BackupIfScheduledBackupIsDueAsync(_deadline.Token).WaitAsync(TestTimeout);
            _time.Advance(TimeSpan.FromHours(1));
            _ = await service.BackupBeforeOperationAsync(DatabaseBackupReason.BeforeJsonRestore, _deadline.Token).WaitAsync(TestTimeout);
            _time.Advance(TimeSpan.FromHours(23));
        }

        string[] names = [.. Directory.GetFiles(BackupDirectory).Select(Path.GetFileName).Order(StringComparer.Ordinal)!];
        Assert.Equal(
            [
                "discweave-20261214T090000000Z-scheduled.sqlite",
                "discweave-20261215T090000000Z-scheduled.sqlite",
                "discweave-20261215T100000000Z-before-json-restore.sqlite",
            ],
            names);
    }

    [Fact(DisplayName = "Backups are off when no backup directory is configured")]
    public async Task Backups_are_off_when_no_backup_directory_is_configured()
    {
        await CreateSourceDatabaseAsync("Closer").WaitAsync(TestTimeout);
        using SqliteDatabaseBackupService service = CreateService(new DatabaseBackupOptions());

        DatabaseBackupResult result = await service.BackupBeforeOperationAsync(DatabaseBackupReason.BeforeReleaseDelete, _deadline.Token).WaitAsync(TestTimeout);

        Assert.Equal(DatabaseBackupStatus.Disabled, result.Status);
        Assert.False(Directory.Exists(BackupDirectory));
    }

    [Fact(DisplayName = "A backup that cannot be written reports a failure and leaves no partial file")]
    public async Task A_backup_that_cannot_be_written_reports_a_failure_and_leaves_no_partial_file()
    {
        await CreateSourceDatabaseAsync("Closer").WaitAsync(TestTimeout);
        await File.WriteAllTextAsync(BackupDirectory, "not a directory").WaitAsync(TestTimeout);
        using SqliteDatabaseBackupService service = CreateService();

        _ = await Assert.ThrowsAsync<DatabaseBackupFailedException>(
            () => service.BackupBeforeOperationAsync(DatabaseBackupReason.BeforeReleaseDelete, _deadline.Token).WaitAsync(TestTimeout));

        Assert.Equal(["discweave.sqlite", "backups"], [.. Directory.GetFileSystemEntries(_root).Select(Path.GetFileName).OrderDescending(StringComparer.Ordinal)!]);
    }

    [Fact(DisplayName = "A backup stamped in the future does not count as recent after the clock moves back")]
    public async Task A_backup_stamped_in_the_future_does_not_count_as_recent_after_the_clock_moves_back()
    {
        await CreateSourceDatabaseAsync("Closer").WaitAsync(TestTimeout);
        _ = Directory.CreateDirectory(BackupDirectory);
        await File.WriteAllTextAsync(Path.Combine(BackupDirectory, "discweave-20261214T090000000Z-scheduled.sqlite"), string.Empty).WaitAsync(TestTimeout);
        await File.WriteAllTextAsync(Path.Combine(BackupDirectory, "discweave-20261214T090000000Z-before-release-delete.sqlite"), string.Empty).WaitAsync(TestTimeout);
        using SqliteDatabaseBackupService service = CreateService();

        DatabaseBackupResult scheduled = await service.BackupIfScheduledBackupIsDueAsync(_deadline.Token).WaitAsync(TestTimeout);
        _time.Advance(TimeSpan.FromMinutes(1));
        DatabaseBackupResult operation = await service.BackupBeforeOperationAsync(DatabaseBackupReason.BeforeReleaseDelete, _deadline.Token).WaitAsync(TestTimeout);

        Assert.Equal(DatabaseBackupStatus.Created, scheduled.Status);
        Assert.Equal(DatabaseBackupStatus.RecentBackupReused, operation.Status);
        Assert.Equal(scheduled.FilePath, operation.FilePath);
    }

    [Fact(DisplayName = "A cancelled backup request writes no backup file")]
    public async Task A_cancelled_backup_request_writes_no_backup_file()
    {
        await CreateSourceDatabaseAsync("Closer").WaitAsync(TestTimeout);
        using SqliteDatabaseBackupService service = CreateService();
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();

        _ = await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => service.BackupBeforeOperationAsync(DatabaseBackupReason.BeforeReleaseDelete, cancellation.Token).WaitAsync(TestTimeout));

        Assert.False(Directory.Exists(BackupDirectory) && Directory.EnumerateFileSystemEntries(BackupDirectory).Any());
    }

    private SqliteDatabaseBackupService CreateService(DatabaseBackupOptions? options = null)
    {
        return new SqliteDatabaseBackupService(
            new SqliteDatabaseBackupSource($"Data Source={DatabasePath}"),
            Options.Create(options ?? new DatabaseBackupOptions { Directory = BackupDirectory }),
            _time,
            NullLogger<SqliteDatabaseBackupService>.Instance);
    }

    private async Task CreateSourceDatabaseAsync(string title)
    {
        await using var connection = new SqliteConnection($"Data Source={DatabasePath};Pooling=False");
        await connection.OpenAsync(_deadline.Token);
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "CREATE TABLE releases (title TEXT NOT NULL); INSERT INTO releases (title) VALUES ($title);";
        _ = command.Parameters.AddWithValue("$title", title);
        _ = await command.ExecuteNonQueryAsync(_deadline.Token);
    }

    private async Task<string[]> ReadTitlesAsync(string databasePath)
    {
        await using var connection = new SqliteConnection($"Data Source={databasePath};Mode=ReadOnly;Pooling=False");
        await connection.OpenAsync(_deadline.Token);
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT title FROM releases";
        await using SqliteDataReader reader = await command.ExecuteReaderAsync(_deadline.Token);
        List<string> titles = [];
        while (await reader.ReadAsync(_deadline.Token))
        {
            titles.Add(reader.GetString(0));
        }

        return [.. titles];
    }
}
