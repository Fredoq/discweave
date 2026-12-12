using System.Globalization;
using System.Text.RegularExpressions;

namespace DiscWeave.Infrastructure.Backups;

internal sealed partial record DatabaseBackupFile(string FilePath, DateTimeOffset CreatedAt, string ReasonCode)
{
    private const string TimestampFormat = "yyyyMMdd'T'HHmmssfff";

    public bool IsScheduled => string.Equals(ReasonCode, DatabaseBackupReason.Scheduled.ToCode(), StringComparison.Ordinal);

    public static string FileNameFor(DateTimeOffset createdAt, DatabaseBackupReason reason)
    {
        string timestamp = createdAt.UtcDateTime.ToString(TimestampFormat, CultureInfo.InvariantCulture);

        return $"discweave-{timestamp}Z-{reason.ToCode()}.sqlite";
    }

    public static IReadOnlyList<DatabaseBackupFile> List(string directory)
    {
        if (!System.IO.Directory.Exists(directory))
        {
            return [];
        }

        List<DatabaseBackupFile> files = [];
        foreach (string filePath in System.IO.Directory.EnumerateFiles(directory, "discweave-*.sqlite"))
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
