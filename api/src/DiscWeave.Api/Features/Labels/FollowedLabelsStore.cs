using System.Text.Json;
using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Api.Features.Labels;

/// <summary>Keeps the labels a collector follows, one local file per collection.</summary>
public sealed class FollowedLabelsStore : IDisposable
{
    private readonly string _directory;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public FollowedLabelsStore(IConfiguration configuration)
    {
        string basePath = Environment.GetEnvironmentVariable("DISCWEAVE_DATA_DIR") ??
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "DiscWeave");
        _directory = configuration["DiscWeave:FollowedLabelsDirectory"] ?? Path.Combine(basePath, "followed-labels");
    }

    public async Task<IReadOnlySet<LabelId>> ReadAsync(CollectionId collectionId, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            return await ReadFileAsync(collectionId, cancellationToken);
        }
        finally
        {
            _ = _gate.Release();
        }
    }

    public async Task SetAsync(CollectionId collectionId, LabelId labelId, bool isFollowed, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            HashSet<LabelId> labelIds = await ReadFileAsync(collectionId, cancellationToken);
            bool changed = isFollowed ? labelIds.Add(labelId) : labelIds.Remove(labelId);
            if (changed)
            {
                await WriteFileAsync(collectionId, labelIds, cancellationToken);
            }
        }
        finally
        {
            _ = _gate.Release();
        }
    }

    public async Task ReplaceAsync(CollectionId collectionId, IEnumerable<LabelId> labelIds, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(labelIds);

        await _gate.WaitAsync(cancellationToken);
        try
        {
            HashSet<LabelId> replacement = [.. labelIds];
            if (replacement.Count > 0 || File.Exists(FilePath(collectionId)))
            {
                await WriteFileAsync(collectionId, replacement, cancellationToken);
            }
        }
        finally
        {
            _ = _gate.Release();
        }
    }

    internal static bool IsStorageFailure(Exception exception)
    {
        return exception is IOException or UnauthorizedAccessException or JsonException;
    }

    private async Task<HashSet<LabelId>> ReadFileAsync(CollectionId collectionId, CancellationToken cancellationToken)
    {
        string path = FilePath(collectionId);
        if (!File.Exists(path))
        {
            return [];
        }

        await using FileStream stream = File.OpenRead(path);
        Guid[] labelIds = await JsonSerializer.DeserializeAsync<Guid[]>(stream, cancellationToken: cancellationToken) ??
            throw new JsonException("Followed labels are invalid");
        return [.. labelIds.Select(labelId => new LabelId(labelId))];
    }

    private async Task WriteFileAsync(CollectionId collectionId, HashSet<LabelId> labelIds, CancellationToken cancellationToken)
    {
        string path = FilePath(collectionId);
        string temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            _ = Directory.CreateDirectory(_directory);
            Guid[] values = [.. labelIds.Select(labelId => labelId.Value).Order()];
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

    private string FilePath(CollectionId collectionId)
    {
        return Path.Combine(_directory, $"{collectionId.Value:N}.json");
    }

    public void Dispose()
    {
        _gate.Dispose();
    }
}
