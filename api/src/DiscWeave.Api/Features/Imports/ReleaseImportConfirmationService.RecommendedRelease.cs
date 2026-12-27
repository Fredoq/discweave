using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public sealed partial class ReleaseImportConfirmationService
{
    private async Task ConfirmRecommendedReleaseAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportSession session,
        ReleaseImportDraft draft,
        ReleaseImportDraftTrack[] tracks,
        CancellationToken cancellationToken)
    {
        ReleaseImportDraftTrack[] allTracks = await context.ReleaseImportDraftTracks
            .Where(track => track.CollectionId == collectionId && track.DraftId == draft.Id)
            .ToArrayAsync(cancellationToken);
        await RecommendedReleaseImport.ValidateAsync(session, draft, allTracks, context, cancellationToken);
        IReadOnlyList<ExternalSourceReference> sources = ReleaseImportProviderReferenceCatalogMapper.ToCatalog(
            draft.ExternalSources, _timeProvider.GetUtcNow());
        Dictionary<ReleaseImportDraftTrackId, TrackId> resolvedTrackIds = CreateSelectedTrackMap(tracks);
        Release release = await CreateReleaseAsync(context, collectionId, draft, tracks, resolvedTrackIds, sources, cancellationToken);
        ReleaseTrack[] rows = [.. release.Tracklist];
        for (int index = 0; index < tracks.Length; index++)
        {
            ReleaseImportDraftTrack track = tracks[index];
            _ = rows[index].UpdatePlacement(TrackPosition.FromNumber(track.Position ?? (index + 1),
                track.Disc ?? string.Empty, track.Side ?? string.Empty), rows[index].TitleOverride);
        }

        release.ReplaceTracklist(rows);
        await MaterializeExternalCollectionItemAsync(context, collectionId, release, draft, cancellationToken);
        IReadOnlyList<ImportReviewIssue> relationWarnings = await AddAcceptedTrackRelationsAsync(
            context, collectionId, session.Id, draft, resolvedTrackIds, cancellationToken);
        AppendDraftIssues(draft, relationWarnings);
        draft.Confirm(release.Id);
        await UpdateSessionStatusAsync(context, session, draft, cancellationToken);
    }
}
