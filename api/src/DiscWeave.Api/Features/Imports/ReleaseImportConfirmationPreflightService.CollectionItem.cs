using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportConfirmationPreflightService
{
    /// <summary>A recommended release is always added as its own edition, even when every track is linked.</summary>
    private static async Task<PreflightTarget> LoadRecommendedTargetAsync(
        DiscWeaveDbContext context,
        ReleaseImportDraft draft,
        IReadOnlyList<ReleaseImportDraftTrack> includedTracks,
        CancellationToken cancellationToken)
    {
        LinkedTrackFiles? files = NewOwnedIntent(draft) is { } owned && LinkedTrackFiles.AreUsedBy(owned)
            ? await LinkedTrackFiles.LoadAsync(
                context, draft.CollectionId, [.. includedTracks.Select(track => track.SelectedTrackId)], cancellationToken)
            : null;
        return new PreflightTarget(OutcomeNewRelease, null, null, PlansLocalFileWork: false, LinkedFiles: files);
    }

    /// <summary>The copy a Discogs release adds. The summary already covers an owned digital one.</summary>
    private static List<ReleaseImportConfirmationActionResponse> CollectionItemActions(
        ReleaseImportDraft draft,
        PreflightTarget target)
    {
        List<ReleaseImportConfirmationActionResponse> actions = [];
        if (NewOwnedIntent(draft) is null)
        {
            Add(actions, "wantedItem", ActionCreate, 1, "Add release to Wanted");
        }
        else if (target.LinkedFiles is null)
        {
            Add(actions, "ownedItem", ActionCreate, 1, "Add owned copy to collection");
        }

        return actions;
    }

    private static ReleaseImportCollectionItemIntent.NewOwned? NewOwnedIntent(ReleaseImportDraft draft)
    {
        return draft.CollectionItemIntent is PresentOptionalValue<ReleaseImportCollectionItemIntent> intent
            ? intent.Value as ReleaseImportCollectionItemIntent.NewOwned
            : null;
    }
}
