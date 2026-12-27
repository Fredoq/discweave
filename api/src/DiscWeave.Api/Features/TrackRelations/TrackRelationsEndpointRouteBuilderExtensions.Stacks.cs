using DiscWeave.Api.Http;
using DiscWeave.Application.Errors;
using DiscWeave.Application.Persistence;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Relations;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace DiscWeave.Api.Features.TrackRelations;

public static partial class TrackRelationsEndpointRouteBuilderExtensions
{
    private static Task<IResult> CreateStackTrackRelationAsync(
        StackTrackRelationRequest request,
        IUnitOfWork unitOfWork,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        TrackStackAssignmentService assignmentService,
        CancellationToken cancellationToken)
    {
        return request.SourceTrackId == request.TargetTrackId
            ? Task.FromResult(MapStackAssignmentFailure(TrackStackAssignmentFailure.SelfRelation))
            : ChangeStackAsync(
                request.SourceTrackId,
                request.TargetTrackId,
                (source, target) => assignmentService.AssignAsync(
                    context,
                    currentCollection.CollectionId,
                    source,
                    target,
                    TrackRelationMapper.ParseType(request.Type),
                    request.MarkTargetAsOriginal,
                    cancellationToken),
                reportCreated: true,
                unitOfWork,
                context,
                currentCollection,
                cancellationToken);
    }

    private static Task<IResult> PromoteStackOriginalAsync(
        PromoteStackOriginalRequest request,
        IUnitOfWork unitOfWork,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        return ChangeStackAsync(
            request.NewOriginalTrackId,
            request.CurrentOriginalTrackId,
            (newOriginal, currentOriginal) => TrackStackAssignmentService.PromoteOriginalAsync(
                context,
                currentCollection.CollectionId,
                newOriginal,
                currentOriginal,
                TrackRelationMapper.ParseType(request.Type),
                cancellationToken),
            reportCreated: false,
            unitOfWork,
            context,
            currentCollection,
            cancellationToken);
    }

    private static Task<IResult> MoveStackAsync(
        MoveStackRequest request,
        IUnitOfWork unitOfWork,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        return ChangeStackAsync(
            request.SourceTrackId,
            request.TargetTrackId,
            (source, target) => TrackStackAssignmentService.MoveStackAsync(
                context,
                currentCollection.CollectionId,
                source,
                target,
                TrackRelationMapper.ParseType(request.Type),
                request.MarkTargetAsOriginal,
                [.. (request.MemberTrackIds ?? []).Select(id => new TrackId(id))],
                cancellationToken),
            reportCreated: false,
            unitOfWork,
            context,
            currentCollection,
            cancellationToken);
    }

    private static async Task<IResult> ChangeStackAsync( // NOSONAR: the endpoints share one transaction and error mapping.
        Guid sourceTrackId,
        Guid targetTrackId,
        Func<Track, Track, Task<TrackStackAssignmentResult>> change,
        bool reportCreated,
        IUnitOfWork unitOfWork,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        await using IDbContextTransaction transaction =
            await context.Database.BeginTransactionAsync(cancellationToken);

        try
        {
            TrackId sourceId = new(sourceTrackId);
            TrackId targetId = new(targetTrackId);
            Track? source = await context.Tracks.SingleOrDefaultAsync(
                track => track.CollectionId == currentCollection.CollectionId &&
                    track.Id == sourceId,
                cancellationToken);
            Track? target = await context.Tracks.SingleOrDefaultAsync(
                track => track.CollectionId == currentCollection.CollectionId &&
                    track.Id == targetId,
                cancellationToken);
            if (source is null || target is null)
            {
                return EndpointErrors.NotFound(
                    TrackRelationTrackConflictCode,
                    TrackRelationTrackConflictMessage);
            }

            TrackStackAssignmentResult result = await change(source, target);
            if (!result.IsSuccess)
            {
                return MapStackAssignmentFailure(result.Failure);
            }

            TrackRelation relation = result.Relation ??
                throw new InvalidOperationException(
                    "A successful stack change must return a relation");
            _ = await unitOfWork.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            TrackRelationResponse response = await ToResponseAsync(relation, context, cancellationToken);
            return reportCreated && result.WasCreated
                ? Results.Created($"/api/track-relations/{relation.Id.Value}", response)
                : Results.Ok(response);
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(
                exception.Code,
                exception.Message);
        }
        catch (ResourceConflictException)
        {
            return StackRelationIdentityConflict();
        }
    }
}
