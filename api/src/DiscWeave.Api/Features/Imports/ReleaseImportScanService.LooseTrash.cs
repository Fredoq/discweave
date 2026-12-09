using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportScanService
{
    // The desktop shell moves the files to Trash first; this records that the
    // pending candidates no longer have files to import.
    public static async Task<ReleaseImportSession?> MarkLooseFilesTrashedAsync(
        Guid sessionGuid,
        ReleaseImportLooseFileTrashRequest request,
        DiscWeaveDbContext context,
        CollectionId collectionId,
        CancellationToken cancellationToken)
    {
        Guid[] requestedIds = [.. (request.CandidateIds ?? [])
            .Where(id => id != Guid.Empty)
            .Distinct()];
        if (requestedIds.Length == 0)
        {
            throw new DomainException(
                "release_import_loose_file.selection_required",
                "Select at least one loose file candidate");
        }

        var sessionId = new ReleaseImportSessionId(sessionGuid);
        ReleaseImportSession? session = await context.ReleaseImportSessions.SingleOrDefaultAsync(
            candidateSession => candidateSession.CollectionId == collectionId && candidateSession.Id == sessionId,
            cancellationToken);
        if (session is null)
        {
            return null;
        }

        ReleaseImportLooseFileCandidateId[] candidateIds = [.. requestedIds.Select(id => new ReleaseImportLooseFileCandidateId(id))];
        ReleaseImportLooseFileCandidate[] candidates = await context.ReleaseImportLooseFileCandidates
            .Where(candidate =>
                candidate.CollectionId == collectionId &&
                candidate.SessionId == sessionId &&
                candidateIds.Contains(candidate.Id))
            .ToArrayAsync(cancellationToken);
        if (candidates.Length != candidateIds.Length)
        {
            throw new DomainException(
                "release_import_loose_file.not_found",
                "Loose file candidate was not found");
        }

        DateTimeOffset now = DateTimeOffset.UtcNow;
        foreach (ReleaseImportLooseFileCandidate candidate in candidates)
        {
            candidate.MarkTrashed(now);
        }

        try
        {
            _ = await context.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            // Another request consumed a candidate after it was read here.
            throw new DomainException(
                "release_import_loose_file.already_consumed",
                "Loose file candidate has already been consumed");
        }

        return session;
    }
}
