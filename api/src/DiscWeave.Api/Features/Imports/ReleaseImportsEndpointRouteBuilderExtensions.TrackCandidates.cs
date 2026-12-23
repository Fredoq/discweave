using DiscWeave.Api.Http;
using DiscWeave.Application.Search;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportsEndpointRouteBuilderExtensions
{
    private const int TrackCandidateLimit = 5;

    // Manual search is not filtered by artist, so any collection track can be linked.
    private static async Task<IResult> SearchTrackCandidatesAsync(
        string? query,
        ICollectionSearchQueries searchQueries,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        string normalizedQuery = query?.Trim() ?? string.Empty;
        if (normalizedQuery.Length == 0)
        {
            return EndpointErrors.BadRequest("search.criteria_required", "Track search text is required");
        }

        CollectionId collectionId = currentCollection.CollectionId;
        CollectionSearchResult result = await searchQueries.SearchAsync(
            new CollectionSearchQuery(normalizedQuery, "track", null, null, null, null, null, null, TrackCandidateLimit, 0),
            cancellationToken);
        TrackId[] trackIds = [.. result.Items.Select(item => new TrackId(item.Id))];
        Track[] tracks = await context.Tracks.AsNoTracking()
            .Where(track => track.CollectionId == collectionId && trackIds.Contains(track.Id))
            .ToArrayAsync(cancellationToken);
        IReadOnlyDictionary<TrackId, TrackMatchDetails> details = await TrackMatchDetails.LoadAsync(
            context,
            collectionId,
            await ImportMainArtistLookup.LoadAsync(context, collectionId, cancellationToken),
            tracks,
            cancellationToken);

        return Results.Ok(new ListResponse<TrackMatchResponse>(
            [.. trackIds.Where(details.ContainsKey).Select(id => details[id].ToResponse("search"))],
            result.Limit,
            result.Offset,
            result.Total));
    }
}
