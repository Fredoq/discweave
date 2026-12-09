using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DiscWeave.Api.Tests;

internal sealed partial class ApiTestHost
{
    // Loads a pending candidate, lets another context attach it, then tries
    // to save the stale copy as trashed.
    public async Task<bool> StaleLooseFileTrashConflictsAsync(Guid candidateId)
    {
        var id = new ReleaseImportLooseFileCandidateId(candidateId);
        await using AsyncServiceScope staleScope = _factory.Services.CreateAsyncScope();
        DiscWeaveDbContext staleContext = staleScope.ServiceProvider.GetRequiredService<DiscWeaveDbContext>();
        ReleaseImportLooseFileCandidate stale = await staleContext.ReleaseImportLooseFileCandidates.SingleAsync(candidate => candidate.Id == id);

        await using (AsyncServiceScope winnerScope = _factory.Services.CreateAsyncScope())
        {
            DiscWeaveDbContext winnerContext = winnerScope.ServiceProvider.GetRequiredService<DiscWeaveDbContext>();
            ReleaseImportLooseFileCandidate winner = await winnerContext.ReleaseImportLooseFileCandidates.SingleAsync(candidate => candidate.Id == id);
            winner.MarkAttachedToRelease(DateTimeOffset.UtcNow);
            _ = await winnerContext.SaveChangesAsync();
        }

        stale.MarkTrashed(DateTimeOffset.UtcNow);
        try
        {
            _ = await staleContext.SaveChangesAsync();
            return false;
        }
        catch (DbUpdateConcurrencyException)
        {
            return true;
        }
    }

    public async Task<string> LooseFileDecisionAsync(Guid candidateId)
    {
        var id = new ReleaseImportLooseFileCandidateId(candidateId);
        await using AsyncServiceScope scope = _factory.Services.CreateAsyncScope();
        DiscWeaveDbContext context = scope.ServiceProvider.GetRequiredService<DiscWeaveDbContext>();
        return await context.ReleaseImportLooseFileCandidates
            .Where(candidate => candidate.Id == id)
            .Select(candidate => candidate.Decision)
            .SingleAsync();
    }
}
