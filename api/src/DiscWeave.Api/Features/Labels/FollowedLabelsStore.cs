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
        _directory = configuration["DiscWeave:FollowedLabelsDirectory"] ?? LocalJsonFile.DefaultDirectory("followed-labels");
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
        Guid[] labelIds = await LocalJsonFile.ReadListAsync<Guid>(FilePath(collectionId), cancellationToken);
        return [.. labelIds.Select(labelId => new LabelId(labelId))];
    }

    private Task WriteFileAsync(CollectionId collectionId, HashSet<LabelId> labelIds, CancellationToken cancellationToken)
    {
        Guid[] values = [.. labelIds.Select(labelId => labelId.Value).Order()];
        return LocalJsonFile.WriteListAsync(FilePath(collectionId), values, cancellationToken);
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
