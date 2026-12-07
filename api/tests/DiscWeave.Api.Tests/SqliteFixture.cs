using System.Collections.Concurrent;
using Microsoft.Data.Sqlite;

namespace DiscWeave.Api.Tests;

public sealed class SqliteFixture : IAsyncLifetime
{
    private readonly ConcurrentBag<string> _dataDirectories = [];
    private readonly ConcurrentBag<string> _connectionStrings = [];

    public Task InitializeAsync()
    {
        return Task.CompletedTask;
    }

    public async Task DisposeAsync()
    {
        foreach (string connectionString in _connectionStrings)
        {
            ReleasePooledConnections(connectionString);
        }

        foreach (string dataDirectory in _dataDirectories)
        {
            await TryDeleteDirectoryAsync(dataDirectory);
        }
    }

    public Task<string> CreateDatabaseAsync(CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        string dataDirectory = Path.Combine(Path.GetTempPath(), $"discweave-api-{Guid.CreateVersion7():N}");
        _ = Directory.CreateDirectory(dataDirectory);
        _dataDirectories.Add(dataDirectory);

        string connectionString = $"Data Source={Path.Combine(dataDirectory, "discweave.sqlite")}";
        _connectionStrings.Add(connectionString);

        return Task.FromResult(connectionString);
    }

    /// <summary>
    /// Closes the pooled SQLite connections of one test database. Microsoft.Data.Sqlite keeps a pool per
    /// connection string for the life of the process, so without this every test database stays open
    /// (file handle plus page cache) until the test run ends.
    /// </summary>
    public static void ReleasePooledConnections(string connectionString)
    {
        using var connection = new SqliteConnection(connectionString);
        SqliteConnection.ClearPool(connection);
    }

    private static async Task TryDeleteDirectoryAsync(string dataDirectory)
    {
        const int maxAttempts = 4;
        for (int attempt = 1; attempt <= maxAttempts; attempt++)
        {
            if (!Directory.Exists(dataDirectory))
            {
                return;
            }

            try
            {
                Directory.Delete(dataDirectory, recursive: true);
                return;
            }
            catch (Exception exception) when (
                (exception is IOException or UnauthorizedAccessException) &&
                attempt < maxAttempts)
            {
                await Task.Delay(TimeSpan.FromMilliseconds(50 * attempt));
            }
            catch (IOException)
            {
                return;
            }
            catch (UnauthorizedAccessException)
            {
                return;
            }
        }
    }
}
