using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

/// <summary>Files that catalog tracks already have on other releases.</summary>
internal sealed class LinkedTrackFiles
{
    private readonly Dictionary<TrackId, LocalAudioFileId> _files;

    private LinkedTrackFiles(Dictionary<TrackId, LocalAudioFileId> files)
    {
        _files = files;
    }

    /// <summary>Only a digital copy consists of files.</summary>
    public static bool AreUsedBy(ReleaseImportCollectionItemIntent.NewOwned owned)
    {
        return owned.Medium is PresentOptionalValue<ReleaseImportMediumIntent> { Value: ReleaseImportMediumIntent.Digital };
    }

    /// <summary>Takes the largest file of a track that has several, as the one of best quality.</summary>
    public static async Task<LinkedTrackFiles> LoadAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        IReadOnlyCollection<TrackId?> trackIds,
        CancellationToken cancellationToken)
    {
        TrackId?[] ids = [.. trackIds.Where(id => id.HasValue).Distinct()];
        var rows = await context.Set<ReleaseTrack>().AsNoTracking()
            .Where(row => row.CollectionId == collectionId && ids.Contains(row.TrackId))
            .Select(row => new { row.Id, row.TrackId })
            .ToArrayAsync(cancellationToken);
        ReleaseTrackId[] rowIds = [.. rows.Select(row => row.Id)];
        DigitalTrackFileLink[] links = await context.DigitalTrackFileLinks.AsNoTracking()
            .Where(link => link.CollectionId == collectionId && rowIds.Contains(link.ReleaseTrackId))
            .ToArrayAsync(cancellationToken);
        LocalAudioFileId[] fileIds = [.. links.Select(link => link.LocalAudioFileId).Distinct()];
        Dictionary<LocalAudioFileId, LocalAudioFile> files = await context.LocalAudioFiles.AsNoTracking()
            .Where(file => file.CollectionId == collectionId && fileIds.Contains(file.Id))
            .ToDictionaryAsync(file => file.Id, cancellationToken);
        Dictionary<ReleaseTrackId, TrackId> trackIdsByRow = rows.ToDictionary(row => row.Id, row => row.TrackId.GetValueOrDefault());

        return new LinkedTrackFiles(links
            .GroupBy(link => trackIdsByRow[link.ReleaseTrackId])
            .ToDictionary(
                group => group.Key,
                group => group.Select(link => files[link.LocalAudioFileId])
                    .OrderByDescending(file => file.SizeBytes is PresentOptionalValue<long> size ? size.Value : 0)
                    .ThenBy(file => file.Id.Value)
                    .First().Id));
    }

    public LocalAudioFileId? Find(TrackId? trackId)
    {
        return trackId is { } id && _files.TryGetValue(id, out LocalAudioFileId fileId) ? fileId : null;
    }
}
