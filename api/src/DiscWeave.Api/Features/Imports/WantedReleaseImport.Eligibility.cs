using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

internal static partial class WantedReleaseImport
{
    private static bool IsWanted(OwnedItem item)
    {
        return item.Holding.Status == OwnershipStatus.Wanted;
    }

    /// <summary>
    /// A release in the collection keeps one digital copy, and a sold one is history that
    /// takes no files.
    /// </summary>
    private static bool CanReceiveFiles(OwnedItem[] copies)
    {
        OwnedItem[] digital = [.. copies.Where(item => item.Holding.Medium.Type == OwnedItemType.Digital)];
        return copies.Any(IsWanted) ||
            (copies.Any(item => item.Holding.Status != OwnershipStatus.Sold) &&
                (digital.Length == 0 || (digital.Length == 1 && digital[0].Holding.Status != OwnershipStatus.Sold)));
    }

    /// <summary>
    /// Files only fill gaps of a release in the collection, so none of them may take the place
    /// of a file the release already has.
    /// </summary>
    private static bool HasPlaceForFiles(
        ReleaseImportDraftTrack[] files,
        Dictionary<ReleaseImportDraftTrackId, ReleaseTrack> rows,
        HashSet<ReleaseTrackId> rowsWithFile)
    {
        ReleaseTrack[] matched = [.. files.Select(track => rows.GetValueOrDefault(track.Id)).OfType<ReleaseTrack>()];
        return matched.Length > 0 && !matched.Any(row => rowsWithFile.Contains(row.Id));
    }

    /// <summary>
    /// A row without a file brings nothing to replace the file of a release row, so giving that
    /// row another track would leave the old recording's file under the new track.
    /// </summary>
    private static bool WouldMisplaceFile(
        ReleaseImportDraftTrack draftTrack,
        ReleaseTrack row,
        HashSet<ReleaseTrackId> rowsWithFile)
    {
        return draftTrack.IsWithoutFile && rowsWithFile.Contains(row.Id) &&
            draftTrack.SelectedTrackId is { } selectedTrackId && selectedTrackId != row.TrackId;
    }

    private static async Task<HashSet<ReleaseTrackId>> LoadRowsWithFileAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Release[] releases,
        CancellationToken cancellationToken)
    {
        ReleaseTrackId[] rowIds = [.. releases.SelectMany(release => release.Tracklist).Select(row => row.Id)];
        return
        [
            .. await context.DigitalTrackFileLinks.AsNoTracking()
                .Where(link => link.CollectionId == collectionId && rowIds.Contains(link.ReleaseTrackId))
                .Select(link => link.ReleaseTrackId)
                .ToArrayAsync(cancellationToken)
        ];
    }
}
