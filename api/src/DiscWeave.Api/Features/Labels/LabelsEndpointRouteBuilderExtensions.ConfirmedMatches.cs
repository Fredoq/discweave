using DiscWeave.Api.Http;
using DiscWeave.Application.Security;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Labels;

public static partial class LabelsEndpointRouteBuilderExtensions
{
    private static void MapConfirmedMatchEndpoints(RouteGroupBuilder group)
    {
        _ = group.MapPost("/{labelId:guid}/discogs/confirmed-matches", ConfirmDiscogsMatchAsync);
        _ = group.MapPost("/{labelId:guid}/discogs/confirmed-matches/undo", UndoConfirmedDiscogsMatchAsync);
    }

    private static Task<IResult> ConfirmDiscogsMatchAsync(Guid labelId, ConfirmedDiscogsMatchRequest request, DiscWeaveDbContext context,
        ICurrentCollection collection, ConfirmedDiscogsMatchesStore store, CancellationToken cancellationToken)
    {
        return SetConfirmedDiscogsMatchAsync(new LabelId(labelId), request, true, context, collection.CollectionId, store, cancellationToken);
    }

    private static Task<IResult> UndoConfirmedDiscogsMatchAsync(Guid labelId, ConfirmedDiscogsMatchRequest request, DiscWeaveDbContext context,
        ICurrentCollection collection, ConfirmedDiscogsMatchesStore store, CancellationToken cancellationToken)
    {
        return SetConfirmedDiscogsMatchAsync(new LabelId(labelId), request, false, context, collection.CollectionId, store, cancellationToken);
    }

    private static async Task<IResult> SetConfirmedDiscogsMatchAsync(LabelId labelId, ConfirmedDiscogsMatchRequest request, bool isConfirmed,
        DiscWeaveDbContext context, CollectionId collectionId, ConfirmedDiscogsMatchesStore store, CancellationToken cancellationToken)
    {
        if (request.ExternalId is not { Length: > 0 and <= 19 } externalId || !externalId.All(char.IsAsciiDigit))
        {
            return EndpointErrors.BadRequest("label.discogs.release_invalid", "Choose a valid Discogs release");
        }

        bool isOnLabel = await context.Releases.AnyAsync(release => release.CollectionId == collectionId &&
            release.Id == new ReleaseId(request.ReleaseId) && release.Labels.Any(label => label.LabelId == labelId), cancellationToken);
        return !isOnLabel
            ? EndpointErrors.NotFound("label.release_not_found", "Release was not found on this label")
            : await WithPreferencesStorageAsync(async () =>
            {
                await store.SetAsync(collectionId, new ConfirmedDiscogsMatch(externalId, request.ReleaseId), isConfirmed, cancellationToken);
                return Results.NoContent();
            });
    }
}
