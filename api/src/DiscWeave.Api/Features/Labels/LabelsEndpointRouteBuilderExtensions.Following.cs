using DiscWeave.Api.Http;
using DiscWeave.Application.Security;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;

namespace DiscWeave.Api.Features.Labels;

public static partial class LabelsEndpointRouteBuilderExtensions
{
    private static void MapFollowingEndpoints(RouteGroupBuilder group)
    {
        _ = group.MapGet("/followed", GetFollowedLabelsAsync).WithName("GetFollowedLabels");
        _ = group.MapPut("/{labelId:guid}/following", SetLabelFollowingAsync).WithName("SetLabelFollowing");
    }

    private static async Task<IResult> GetFollowedLabelsAsync(
        ICurrentCollection collection,
        FollowedLabelsStore store,
        CancellationToken cancellationToken)
    {
        try
        {
            IReadOnlySet<LabelId> labelIds = await store.ReadAsync(collection.CollectionId, cancellationToken);
            return Results.Ok(new FollowedLabelsResponse([.. labelIds.Select(labelId => labelId.Value)]));
        }
        catch (Exception exception) when (FollowedLabelsStore.IsStorageFailure(exception))
        {
            return FollowedLabelsUnavailable();
        }
    }

    private static async Task<IResult> SetLabelFollowingAsync(
        Guid labelId,
        LabelFollowingRequest request,
        DiscWeaveDbContext context,
        ICurrentCollection collection,
        FollowedLabelsStore store,
        CancellationToken cancellationToken)
    {
        if (request.IsFollowed is not { } isFollowed)
        {
            return EndpointErrors.BadRequest("label.following_required", "Say whether the label is followed");
        }

        if (!await HasLabelAsync(labelId, context, collection, cancellationToken))
        {
            return MissingLabel();
        }

        try
        {
            await store.SetAsync(collection.CollectionId, new LabelId(labelId), isFollowed, cancellationToken);
            return Results.Ok(new LabelFollowingResponse(labelId, isFollowed));
        }
        catch (Exception exception) when (FollowedLabelsStore.IsStorageFailure(exception))
        {
            return FollowedLabelsUnavailable();
        }
    }

    internal static IResult FollowedLabelsUnavailable()
    {
        return Results.Json(
            new ErrorResponse("label.following_unavailable", "Followed labels could not be read or saved"),
            statusCode: StatusCodes.Status503ServiceUnavailable);
    }
}
