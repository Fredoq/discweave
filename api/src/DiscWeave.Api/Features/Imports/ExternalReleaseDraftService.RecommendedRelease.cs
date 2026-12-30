using System.Globalization;
using DiscWeave.Application.ExternalMetadata;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace DiscWeave.Api.Features.Imports;

public sealed partial class ExternalReleaseDraftService
{
    /// <summary>
    /// Opens a Discogs release for review. Releases waiting for review share one import, and a
    /// release that is already waiting is opened again instead of being added twice.
    /// </summary>
    public async Task<ReleaseImportDraft> CreateRecommendedReleaseAsync(
        CollectionId collectionId,
        RecommendedReleaseDraftRequest request,
        CancellationToken cancellationToken)
    {
        if (!long.TryParse(request.DiscogsReleaseId, NumberStyles.None, CultureInfo.InvariantCulture, out long id) || id <= 0)
        {
            throw new DomainException("import.recommended_release_invalid", "A valid Discogs release identifier is required");
        }

        string releaseId = id.ToString(CultureInfo.InvariantCulture);
        ReleaseImportDraft? openDraft = await FindOpenRecommendedDraftAsync(collectionId, releaseId, cancellationToken);
        if (openDraft is not null)
        {
            return openDraft;
        }

        ExternalMetadataResult<ExternalMetadataReleaseDetail> result = await _bindingValidator.GetRecommendedReleaseAsync(
            releaseId, cancellationToken);
        if (!result.IsSuccess)
        {
            throw new DomainException(result.Error.Code, "The provider release could not be verified");
        }

        ExternalMetadataReleaseDetail release = result.Value;
        RecommendedReleaseDraftFields fields = await RecommendedReleaseDraftFields.LoadAsync(
            _context, collectionId, release, cancellationToken);

        // The write transaction is exclusive, so a concurrent request sees the import and draft created here.
        await using IDbContextTransaction transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
        openDraft = await FindOpenRecommendedDraftAsync(collectionId, releaseId, cancellationToken);
        if (openDraft is not null)
        {
            return openDraft;
        }

        ReleaseImportSession session = await OpenSharedSessionAsync(collectionId, cancellationToken);
        var draft = ReleaseImportDraft.CreateExternalMetadata(collectionId, session.Id,
            ReleaseImportDraftId.New(), fields.ToDraftFields(release), ReleaseImportLocalProvenanceSelection.Empty());
        draft.UnionAuthoritativeExternalSources(RecommendedReleaseImport.Sources(release));
        draft.SetExternalCollectionItemIntent(InferUnambiguousWantedIntent(release.Formats));
        _ = _context.ReleaseImportDrafts.Add(draft);
        for (int index = 0; index < release.Tracklist.Count; index++)
        {
            var track = ReleaseImportDraftTrack.CreateExternalMetadata(collectionId, draft.Id,
                ReleaseImportDraftTrackId.New(), fields.ToTrackFields(release.Tracklist[index], index));
            _ = _context.ReleaseImportDraftTracks.Add(track);
        }

        session.UpdateCounts(
            session.DraftCount + 1, session.TrackCount + release.Tracklist.Count, 0, 0, _timeProvider.GetUtcNow());
        _ = await _context.SaveChangesAsync(cancellationToken);
        await ReleaseImportRelationSuggestionService.GenerateAsync(
            _context, collectionId, session.Id, cancellationToken, draft.Id);
        await transaction.CommitAsync(cancellationToken);
        return draft;
    }

    private async Task<ReleaseImportDraft?> FindOpenRecommendedDraftAsync(
        CollectionId collectionId,
        string releaseId,
        CancellationToken cancellationToken)
    {
        ReleaseImportSession[] sessions = await OpenExternalSessions(collectionId)
            .AsNoTracking()
            .ToArrayAsync(cancellationToken);
        ReleaseImportSessionId[] sessionIds = [.. sessions.Select(session => session.Id)];
        ReleaseImportDraft[] drafts = await _context.ReleaseImportDrafts.AsNoTracking()
            .Where(draft =>
                draft.CollectionId == collectionId &&
                sessionIds.Contains(draft.SessionId) &&
                (draft.Status == ReleaseImportDraftStatus.NeedsReview || draft.Status == ReleaseImportDraftStatus.Ready))
            .ToArrayAsync(cancellationToken);
        return drafts.FirstOrDefault(draft =>
            RecommendedReleaseImport.IsRecommendedRelease(sessions.Single(session => session.Id == draft.SessionId), draft) &&
            RecommendedReleaseImport.ReleaseSource(draft).ExternalId == releaseId);
    }

    private async Task<ReleaseImportSession> OpenSharedSessionAsync(
        CollectionId collectionId,
        CancellationToken cancellationToken)
    {
        ReleaseImportSession? open = await OpenExternalSessions(collectionId)
            .FirstOrDefaultAsync(
                session => EF.Property<string?>(session, "_idempotencyRequestFingerprint") ==
                    RecommendedReleaseImport.SharedFingerprint,
                cancellationToken);
        if (open is not null)
        {
            return open;
        }

        var sessionId = ReleaseImportSessionId.New();
        var session = ReleaseImportSession.CreateExternalMetadata(
            collectionId,
            sessionId,
            $"recommended-releases:{sessionId.Value}",
            RecommendedReleaseImport.SharedFingerprint,
            _timeProvider.GetUtcNow());
        _ = _context.ReleaseImportSessions.Add(session);
        return session;
    }

    private IQueryable<ReleaseImportSession> OpenExternalSessions(CollectionId collectionId)
    {
        return _context.ReleaseImportSessions.Where(session =>
            session.CollectionId == collectionId &&
            session.SourceKind == ReleaseImportSourceKind.ExternalMetadata &&
            session.Status == ReleaseImportSessionStatus.ReadyForReview &&
            session.ArchivedAt == null);
    }
}
