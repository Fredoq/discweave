using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

internal static class ReleaseImportDraftTrackQueries
{
    /// <summary>
    /// Loads the rows of a draft as they are being edited, with rows that were added or removed
    /// but are not saved yet.
    /// </summary>
    public static async Task<ReleaseImportDraftTrack[]> LoadEditedTracksAsync(
        this DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportDraftId draftId,
        CancellationToken cancellationToken)
    {
        await context.ReleaseImportDraftTracks
            .Where(track => track.CollectionId == collectionId && track.DraftId == draftId)
            .LoadAsync(cancellationToken);

        // Local leaves out removed rows and includes added ones.
        return
        [
            .. context.ReleaseImportDraftTracks.Local
                .Where(track => track.CollectionId == collectionId && track.DraftId == draftId)
        ];
    }
}
