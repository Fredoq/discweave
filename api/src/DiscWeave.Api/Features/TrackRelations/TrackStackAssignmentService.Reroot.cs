using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Relations;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.TrackRelations;

public sealed partial class TrackStackAssignmentService
{
    // Re-rooting keeps the stack a relation-derived view with a single original:
    // the current original becomes a member of the new original, the original
    // marker moves, and the current original's direct members are re-attached
    // to the new original with their relation types unchanged.
    public static async Task<TrackStackAssignmentResult> PromoteOriginalAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Track newOriginal,
        Track currentOriginal,
        string relationTypeCode,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(newOriginal);
        ArgumentNullException.ThrowIfNull(currentOriginal);
        ArgumentException.ThrowIfNullOrWhiteSpace(relationTypeCode);

        StackChange change = await LoadStackChangeAsync(
            context, collectionId, currentOriginal, newOriginal, relationTypeCode, cancellationToken);
        if (change.LoadFailure != TrackStackAssignmentFailure.None)
        {
            return Failure(change.LoadFailure);
        }

        if (!currentOriginal.Metadata.IsOriginal || change.Graph.IsMember(currentOriginal.Id))
        {
            return Failure(TrackStackAssignmentFailure.CurrentOriginalNotRoot);
        }

        bool isStackMember = change.Graph.Project(currentOriginal).Members
            .Any(member => member.Track.Id == newOriginal.Id);
        if (!isStackMember && !change.Graph.IsStandalone(newOriginal.Id))
        {
            return Failure(TrackStackAssignmentFailure.NewOriginalOutsideStack);
        }

        // A member's own outgoing stack links pointed toward the old original;
        // the new original has none. Its incoming members stay attached.
        string[] stackTypeCodes = change.StackTypeCodes;
        TrackRelation[] detachedRelations = await context.TrackRelations
            .Where(relation =>
                relation.CollectionId == collectionId &&
                relation.SourceTrackId == newOriginal.Id &&
                stackTypeCodes.Contains(relation.RelationType))
            .ToArrayAsync(cancellationToken);
        context.TrackRelations.RemoveRange(detachedRelations);

        await ReattachDirectMembersAsync(
            context, collectionId, currentOriginal, newOriginal, stackTypeCodes, cancellationToken);

        var relation = TrackRelation.Create(
            TrackRelationId.New(),
            collectionId,
            currentOriginal.Id,
            newOriginal.Id,
            change.RelationType);
        _ = context.TrackRelations.Add(relation);
        currentOriginal.UpdateMetadata(currentOriginal.Metadata.WithOriginalMarker(false));
        newOriginal.UpdateMetadata(newOriginal.Metadata.WithOriginalMarker(true));

        return Success(relation, wasCreated: true);
    }

    // Deeper members follow because they stay linked to the direct ones.
    private static async Task ReattachDirectMembersAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Track from,
        Track to,
        string[] stackTypeCodes,
        CancellationToken cancellationToken)
    {
        TrackRelation[] memberRelations = await context.TrackRelations
            .Where(relation =>
                relation.CollectionId == collectionId &&
                relation.TargetTrackId == from.Id &&
                relation.SourceTrackId != to.Id &&
                stackTypeCodes.Contains(relation.RelationType))
            .ToArrayAsync(cancellationToken);
        TrackRelation[] existingRelations = await context.TrackRelations
            .Where(relation =>
                relation.CollectionId == collectionId &&
                relation.TargetTrackId == to.Id)
            .ToArrayAsync(cancellationToken);
        foreach (TrackRelation memberRelation in memberRelations)
        {
            bool alreadyLinked = existingRelations.Any(existing =>
                existing.SourceTrackId == memberRelation.SourceTrackId &&
                string.Equals(existing.RelationType, memberRelation.RelationType, StringComparison.Ordinal));
            if (alreadyLinked)
            {
                _ = context.TrackRelations.Remove(memberRelation);
            }
            else
            {
                memberRelation.Update(memberRelation.SourceTrackId, to.Id, memberRelation.RelationType);
            }
        }
    }
}
