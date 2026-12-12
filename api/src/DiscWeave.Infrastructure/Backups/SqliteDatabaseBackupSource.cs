using Microsoft.Data.Sqlite;

namespace DiscWeave.Infrastructure.Backups;

internal sealed class SqliteDatabaseBackupSource
{
    public SqliteDatabaseBackupSource(string connectionString)
    {
        var builder = new SqliteConnectionStringBuilder(connectionString)
        {
            Mode = SqliteOpenMode.ReadOnly,
            Pooling = false,
        };
        ReadOnlyConnectionString = builder.ToString();
    }

    public string ReadOnlyConnectionString { get; }
}
