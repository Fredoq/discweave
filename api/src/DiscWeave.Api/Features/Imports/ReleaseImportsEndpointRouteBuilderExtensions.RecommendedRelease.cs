using DiscWeave.Api.Http;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportsEndpointRouteBuilderExtensions
{
    private static async Task<IResult> CreateRecommendedReleaseDraftAsync(
        RecommendedReleaseDraftRequest request,
        ExternalReleaseDraftService service,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        try
        {
            ReleaseImportDraft draft = await service.CreateRecommendedReleaseAsync(
                currentCollection.CollectionId, request, cancellationToken);
            return Results.Created($"/api/imports/{draft.SessionId.Value}",
                new RecommendedReleaseDraftResponse(draft.SessionId.Value, draft.Id.Value));
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(exception.Code, exception.Message);
        }
    }
}
