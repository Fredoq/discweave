using DiscWeave.Api.Http;
using DiscWeave.Application.Errors;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.Ratings;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Tracks;

public static partial class TracksEndpointRouteBuilderExtensions
{
    private static async Task<IResult> DeleteTrackAsync(
        Guid trackId,
        HttpRequest request,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        if (!DeleteConfirmation.Matches(request, "track", trackId))
        {
            return EndpointErrors.DeleteConfirmationRequired();
        }

        Track? track = await context.Tracks.SingleOrDefaultAsync(
            entity => entity.CollectionId == currentCollection.CollectionId && entity.Id == new TrackId(trackId),
            cancellationToken);
        if (track is null)
        {
            return EndpointErrors.NotFound("track.not_found", "Track was not found");
        }

        await using Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction transaction =
            await context.Database.BeginTransactionAsync(cancellationToken);

        try
        {
            if (await TrackHasExternalDependentsAsync(track.Id, context, currentCollection.CollectionId, cancellationToken))
            {
                return EndpointErrors.Conflict("track.delete_conflict", "Track was not deleted because other records, such as a track relation, a playlist or an import draft, still use it");
            }

            Release[] releases = await context.Releases
                .Where(release => release.CollectionId == currentCollection.CollectionId)
                .ToArrayAsync(cancellationToken);
            Release[] linkedReleases =
                [.. releases.Where(release => release.Tracklist.Any(releaseTrack => releaseTrack.TrackId == track.Id))];
            if (linkedReleases.Length > 1)
            {
                return EndpointErrors.Conflict(
                    "track.delete_shared",
                    "Track was not deleted because it appears on more than one release");
            }

            foreach (Release release in linkedReleases)
            {
                release.ReplaceTracklist([.. release.Tracklist.Where(releaseTrack => releaseTrack.TrackId != track.Id)]);
            }

            Credit[] trackCredits = await context.Credits
                .Where(credit =>
                    credit.CollectionId == currentCollection.CollectionId &&
                    EF.Property<TrackId?>(credit, "_targetTrackId") == track.Id)
                .ToArrayAsync(cancellationToken);
            RatingValue[] trackRatings = await context.RatingValues
                .Where(rating =>
                    rating.CollectionId == currentCollection.CollectionId &&
                    EF.Property<TrackId?>(rating, "_targetTrackId") == track.Id)
                .ToArrayAsync(cancellationToken);
            context.Credits.RemoveRange(trackCredits);
            context.RatingValues.RemoveRange(trackRatings);
            _ = context.Tracks.Remove(track);

            _ = await context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return Results.NoContent();
        }
        catch (ResourceHasDependentsException)
        {
            return EndpointErrors.Conflict("track.delete_conflict", "Track was not deleted because other records, such as a track relation, a playlist or an import draft, still use it");
        }
    }

    private static async Task<bool> TrackHasExternalDependentsAsync(
        TrackId trackId,
        DiscWeaveDbContext context,
        CollectionId collectionId,
        CancellationToken cancellationToken)
    {
        bool hasRelations = await context.TrackRelations.AnyAsync(
            relation =>
                relation.CollectionId == collectionId &&
                (relation.SourceTrackId == trackId || relation.TargetTrackId == trackId),
            cancellationToken);
        return hasRelations;
    }
}
