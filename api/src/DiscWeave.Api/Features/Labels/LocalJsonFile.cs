using System.Text.Json;

namespace DiscWeave.Api.Features.Labels;

/// <summary>Reads and replaces small private settings files kept next to the SQLite archive.</summary>
internal static class LocalJsonFile
{
    public static string DefaultDirectory(string name)
    {
        string basePath = Environment.GetEnvironmentVariable("DISCWEAVE_DATA_DIR") ??
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "DiscWeave");
        return Path.Combine(basePath, name);
    }

    /// <summary>Returns an empty list when nothing was saved yet.</summary>
    public static async Task<T[]> ReadListAsync<T>(string path, CancellationToken cancellationToken)
    {
        if (!File.Exists(path))
        {
            return [];
        }

        await using FileStream stream = File.OpenRead(path);
        return await JsonSerializer.DeserializeAsync<T[]>(stream, cancellationToken: cancellationToken) ??
            throw new JsonException("Local settings are invalid");
    }

    public static async Task WriteListAsync<T>(string path, T[] values, CancellationToken cancellationToken)
    {
        string directory = Path.GetDirectoryName(path)
            ?? throw new ArgumentException("The settings file needs a folder", nameof(path));
        string temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            _ = Directory.CreateDirectory(directory);
            await File.WriteAllTextAsync(temporary, JsonSerializer.Serialize(values), cancellationToken);
            if (!OperatingSystem.IsWindows())
            {
                File.SetUnixFileMode(temporary, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            }

            File.Move(temporary, path, true);
        }
        finally
        {
            if (File.Exists(temporary))
            {
                File.Delete(temporary);
            }
        }
    }
}
