using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Api.Features.Labels;

/// <summary>Keeps the matches a collector confirmed when nothing on the release itself can record the answer, one local file per collection.</summary>
public sealed class ConfirmedDiscogsMatchesStore : IDisposable
{
    private readonly string _directory;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public ConfirmedDiscogsMatchesStore(IConfiguration configuration)
    {
        _directory = configuration["DiscWeave:ConfirmedDiscogsMatchesDirectory"] ?? LocalJsonFile.DefaultDirectory("confirmed-discogs-matches");
    }

    public async Task<IReadOnlySet<ConfirmedDiscogsMatch>> ReadAsync(CollectionId collectionId, CancellationToken cancellationToken)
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

    public async Task SetAsync(CollectionId collectionId, ConfirmedDiscogsMatch match, bool isConfirmed, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            HashSet<ConfirmedDiscogsMatch> matches = await ReadFileAsync(collectionId, cancellationToken);
            if (isConfirmed ? matches.Add(match) : matches.Remove(match))
            {
                await LocalJsonFile.WriteListAsync(FilePath(collectionId), [.. matches], cancellationToken);
            }
        }
        finally
        {
            _ = _gate.Release();
        }
    }

    private async Task<HashSet<ConfirmedDiscogsMatch>> ReadFileAsync(CollectionId collectionId, CancellationToken cancellationToken)
    {
        return [.. await LocalJsonFile.ReadListAsync<ConfirmedDiscogsMatch>(FilePath(collectionId), cancellationToken)];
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
