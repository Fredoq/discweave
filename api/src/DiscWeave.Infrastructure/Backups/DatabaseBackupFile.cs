using System.Globalization;
using System.Text.RegularExpressions;

namespace DiscWeave.Infrastructure.Backups;

internal sealed partial record DatabaseBackupFile
{
    private const string TimestampFormat = "yyyyMMdd'T'HHmmssfff";

    public DatabaseBackupFile(string filePath, DateTimeOffset createdAt, string reasonCode)
    {
        FilePath = filePath;
        CreatedAt = createdAt;
        ReasonCode = reasonCode;
    }

    public string FilePath { get; }

    public DateTimeOffset CreatedAt { get; }

    public string ReasonCode { get; }

    public bool IsScheduled => string.Equals(ReasonCode, DatabaseBackupReason.Scheduled.ToCode(), StringComparison.Ordinal);

    public static string FileNameFor(DateTimeOffset createdAt, DatabaseBackupReason reason)
    {
        string timestamp = createdAt.UtcDateTime.ToString(TimestampFormat, CultureInfo.InvariantCulture);

        return $"discweave-{timestamp}Z-{reason.ToCode()}.sqlite";
    }

    public static IReadOnlyList<DatabaseBackupFile> List(string directory)
    {
        if (!Directory.Exists(directory))
        {
            return [];
        }

        List<DatabaseBackupFile> files = [];
        foreach (string filePath in Directory.EnumerateFiles(directory, "discweave-*.sqlite"))
        {
            Match match = FileNamePattern().Match(Path.GetFileName(filePath));
            if (match.Success &&
                DateTime.TryParseExact(
                    match.Groups["timestamp"].Value,
                    TimestampFormat,
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal,
                    out DateTime createdAt))
            {
                files.Add(new DatabaseBackupFile(filePath, new DateTimeOffset(createdAt, TimeSpan.Zero), match.Groups["reason"].Value));
            }
        }

        return [.. files.OrderByDescending(file => file.CreatedAt)];
    }

    [GeneratedRegex(@"^discweave-(?<timestamp>\d{8}T\d{9})Z-(?<reason>[a-z-]+)\.sqlite$", RegexOptions.CultureInvariant)]
    private static partial Regex FileNamePattern();
}
