using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public sealed partial class ReleaseImportConfirmationService
{
    private static async Task MaterializeExternalCollectionItemAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Release release,
        ReleaseImportDraft draft,
        CancellationToken cancellationToken)
    {
        if (draft.CollectionItemIntent is not PresentOptionalValue<ReleaseImportCollectionItemIntent> intent)
        {
            throw new DomainException(
                "release_import.collection_item_required",
                "External imports require a collection-item intent");
        }

        switch (intent.Value)
        {
            case ReleaseImportCollectionItemIntent.NewWanted wanted:
                _ = await AddCollectionItemAsync(
                    context, release, OwnershipStatus.Wanted, wanted.Medium, cancellationToken);
                return;
            case ReleaseImportCollectionItemIntent.NewOwned owned:
                OwnedItem? ownedItem = await AddCollectionItemAsync(
                    context, release, OwnershipStatus.Owned, owned.Medium, cancellationToken);
                if (ownedItem is not null && LinkedTrackFiles.AreUsedBy(owned))
                {
                    await LinkExistingTrackFilesAsync(context, release, ownedItem.Id, cancellationToken);
                }

                return;
            case ReleaseImportCollectionItemIntent.ReuseExisting reuse:
                OwnedItem item = await context.OwnedItems.SingleOrDefaultAsync(
                    candidate => candidate.CollectionId == collectionId && candidate.Id == reuse.OwnedItemId,
                    cancellationToken) ?? throw new DomainException(
                        "release_import.reuse_owned_item_not_found",
                        "The selected collection item was not found");
                if (item.ReleaseId != release.Id || !reuse.MatchesCurrentMedium(item.Holding.Medium))
                {
                    throw new DomainException(
                        "release_import.reuse_owned_item_invalid",
                        "The selected collection item does not match the confirmed release and medium");
                }

                return;
            default:
                throw new DomainException(
                    "release_import.collection_item_required",
                    "External imports require a supported collection-item intent");
        }
    }

    /// <summary>
    /// Adds a copy unless the release already has one of the same medium. An owned copy
    /// takes the place of a wanted one.
    /// </summary>
    private static async Task<OwnedItem?> AddCollectionItemAsync(
        DiscWeaveDbContext context,
        Release release,
        OwnershipStatus status,
        IOptionalValue<ReleaseImportMediumIntent> medium,
        CancellationToken cancellationToken)
    {
        IMedium catalogMedium = ToCatalogMedium(medium is PresentOptionalValue<ReleaseImportMediumIntent> present
            ? present.Value
            : throw new DomainException(
                "release_import.collection_item_medium_required",
                "A medium must be selected before confirmation"));
        OwnedItem[] existingItems = await context.OwnedItems
            .Where(item => item.CollectionId == release.CollectionId &&
                EF.Property<ReleaseId>(item, "_releaseId") == release.Id)
            .ToArrayAsync(cancellationToken);
        OwnedItem[] sameMediumItems =
        [
            .. existingItems.Where(item => item.Holding.Medium.Code == catalogMedium.Code &&
                item.Holding.Medium.Description == catalogMedium.Description)
        ];
        // A sold copy is history, so it does not stand for an owned one.
        if (status == OwnershipStatus.Owned
            ? sameMediumItems.Any(item => item.Holding.Status is OwnershipStatus.Owned or OwnershipStatus.NeedsDigitization)
            : sameMediumItems.Length > 0)
        {
            return null;
        }

        if (sameMediumItems.FirstOrDefault(item => item.Holding.Status == OwnershipStatus.Wanted) is { } wantedItem)
        {
            wantedItem.UpdateHolding(wantedItem.Holding.WithStatus(OwnershipStatus.Owned));
            return wantedItem;
        }

        var item = OwnedItem.Create(release.CollectionId, OwnedItemId.New(), release.Id, status, catalogMedium);
        _ = context.OwnedItems.Add(item);
        return item;
    }

    /// <summary>Rows without a file take the one their track has on another release.</summary>
    private static async Task LinkExistingTrackFilesAsync(
        DiscWeaveDbContext context,
        Release release,
        OwnedItemId digitalOwnedItemId,
        CancellationToken cancellationToken)
    {
        LinkedTrackFiles files = await LinkedTrackFiles.LoadAsync(
            context, release.CollectionId, [.. release.Tracklist.Select(row => row.TrackId)], cancellationToken);
        await context.DigitalTrackFileLinks
            .Where(link => link.CollectionId == release.CollectionId && link.DigitalOwnedItemId == digitalOwnedItemId)
            .LoadAsync(cancellationToken);
        // Links added by this confirmation are not saved yet.
        HashSet<ReleaseTrackId> linkedRowIds =
        [
            .. context.DigitalTrackFileLinks.Local
                .Where(link => link.DigitalOwnedItemId == digitalOwnedItemId)
                .Select(link => link.ReleaseTrackId)
        ];
        foreach (ReleaseTrack row in release.Tracklist.Where(row => !linkedRowIds.Contains(row.Id)))
        {
            if (files.Find(row.TrackId) is { } fileId)
            {
                _ = context.DigitalTrackFileLinks.Add(DigitalTrackFileLink.Create(
                    release.CollectionId, DigitalTrackFileLinkId.New(), digitalOwnedItemId, row.Id, fileId));
            }
        }
    }
}
