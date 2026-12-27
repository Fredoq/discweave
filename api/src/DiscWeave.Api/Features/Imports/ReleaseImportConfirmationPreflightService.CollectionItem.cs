using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportConfirmationPreflightService
{
    /// <summary>The copy a Discogs release adds, and the files an owned digital copy reuses.</summary>
    private static async Task<IReadOnlyList<ReleaseImportConfirmationActionResponse>> CollectionItemActionsAsync(
        DiscWeaveDbContext context,
        ReleaseImportDraft draft,
        IReadOnlyList<ReleaseImportDraftTrack> includedTracks,
        CancellationToken cancellationToken)
    {
        List<ReleaseImportConfirmationActionResponse> actions = [];
        if (draft.CollectionItemIntent is not PresentOptionalValue<ReleaseImportCollectionItemIntent>
            {
                Value: ReleaseImportCollectionItemIntent.NewOwned owned
            })
        {
            Add(actions, "wantedItem", ActionCreate, 1, "Add release to Wanted");
            return actions;
        }

        Add(actions, "ownedItem", ActionCreate, 1, "Add owned copy to collection");
        if (LinkedTrackFiles.AreUsedBy(owned))
        {
            LinkedTrackFiles files = await LinkedTrackFiles.LoadAsync(
                context, draft.CollectionId, [.. includedTracks.Select(track => track.SelectedTrackId)], cancellationToken);
            Add(actions, "digitalTrackFileLink", ActionCreate,
                includedTracks.Count(track => files.Find(track.SelectedTrackId) is not null), "Use files of linked tracks");
        }

        return actions;
    }
}
