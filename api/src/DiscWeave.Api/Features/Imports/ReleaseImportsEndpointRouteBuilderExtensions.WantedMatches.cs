using DiscWeave.Api.Http;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportsEndpointRouteBuilderExtensions
{
    /// <summary>Checks the draft as it is being edited, without saving it.</summary>
    private static async Task<IResult> FindWantedMatchesAsync(
        Guid sessionId,
        Guid draftId,
        ReleaseImportDraftUpdateRequest request,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        ReleaseImportDraft? draft = await FindDraftAsync(
            context, currentCollection.CollectionId, sessionId, draftId, cancellationToken);
        if (draft is null)
        {
            return ReleaseImportDraftNotFound();
        }

        try
        {
            await ApplyDraftUpdateAsync(request, draft, context, cancellationToken);
            ReleaseImportDraftTrack[] tracks = await context.ReleaseImportDraftTracks
                .Where(track => track.CollectionId == draft.CollectionId && track.DraftId == draft.Id)
                .ToArrayAsync(cancellationToken);
            return Results.Ok(await WantedReleaseImport.FindMatchesAsync(
                context,
                draft.CollectionId,
                draft,
                [.. tracks.Where(track => !track.IsSkipped)],
                cancellationToken));
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(exception.Code, exception.Message);
        }
    }
}
