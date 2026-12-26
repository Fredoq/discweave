using DiscWeave.Api.Features.Settings;
using DiscWeave.Application.Catalog.TrackStacks;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Relations;
using DiscWeave.Domain.Settings;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using DiscWeave.Infrastructure.Persistence.Queries;

namespace DiscWeave.Api.Features.TrackRelations;

public sealed partial class TrackStackAssignmentService
{
    // Moving a stack keeps one original per stack: the source root becomes a
    // member of the target root and loses its original marker, and its direct
    // members are re-attached to the target with their relation types unchanged.
    public static async Task<TrackStackAssignmentResult> MoveStackAsync( // NOSONAR: the move requires the complete relation context.
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Track source,
        Track target,
        string relationTypeCode,
        bool markTargetAsOriginal,
        IReadOnlyCollection<TrackId> expectedMemberIds,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(source);
        ArgumentNullException.ThrowIfNull(target);
        ArgumentException.ThrowIfNullOrWhiteSpace(relationTypeCode);
        ArgumentNullException.ThrowIfNull(expectedMemberIds);

        StackChange change = await LoadStackChangeAsync(
            context, collectionId, source, target, relationTypeCode, cancellationToken);
        if (change.LoadFailure != TrackStackAssignmentFailure.None)
        {
            return Failure(change.LoadFailure);
        }

        TrackStackAssignmentFailure failure = true switch
        {
            _ when change.Graph.WouldCreateCycle(source.Id, target.Id) => TrackStackAssignmentFailure.Cycle,
            _ when change.Graph.IsMember(source.Id) => TrackStackAssignmentFailure.SourceNotRoot,
            _ when change.Graph.IsMember(target.Id) => TrackStackAssignmentFailure.TargetNotStandalone,
            _ when !markTargetAsOriginal && !target.Metadata.IsOriginal =>
                TrackStackAssignmentFailure.TargetNotOriginal,
            _ when !change.Graph.Project(source).Members.Select(member => member.Track.Id).ToHashSet()
                .SetEquals(expectedMemberIds) => TrackStackAssignmentFailure.SourceMembersChanged,
            _ => TrackStackAssignmentFailure.None
        };
        if (failure != TrackStackAssignmentFailure.None)
        {
            return Failure(failure);
        }

        await ReattachDirectMembersAsync(context, collectionId, source, target, change.StackTypeCodes, cancellationToken);
        var relation = TrackRelation.Create(
            TrackRelationId.New(),
            collectionId,
            source.Id,
            target.Id,
            change.RelationType);
        _ = context.TrackRelations.Add(relation);
        source.UpdateMetadata(source.Metadata.WithOriginalMarker(false));
        target.UpdateMetadata(target.Metadata.WithOriginalMarker(true));

        return Success(relation, wasCreated: true);
    }

    private static async Task<StackChange> LoadStackChangeAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Track source,
        Track target,
        string relationTypeCode,
        CancellationToken cancellationToken)
    {
        TrackStackAssignmentFailure scopeFailure = GetScopeFailure(collectionId, source, target);
        if (scopeFailure != TrackStackAssignmentFailure.None)
        {
            return StackChange.Failed(scopeFailure);
        }

        string relationType = await DictionaryValidation.RequireActiveCodeAsync(
            context,
            collectionId,
            DictionaryKind.TrackRelationType,
            relationTypeCode,
            TrackRelationTypeInvalidCode,
            TrackRelationTypeInvalidMessage,
            cancellationToken);
        string[] stackTypeCodes =
        [
            .. await TrackStackSettingsReader.GetDefaultRelationTypeCodesAsync(context, collectionId, cancellationToken)
        ];
        if (!stackTypeCodes.Contains(relationType, StringComparer.Ordinal))
        {
            return StackChange.Failed(TrackStackAssignmentFailure.RelationTypeNotConfigured);
        }

        TrackStackGraph graph = await LoadGraphAsync(
            context,
            collectionId,
            stackTypeCodes,
            await LoadCurrentRelationsAsync(context, collectionId, cancellationToken),
            cancellationToken);
        return new StackChange(TrackStackAssignmentFailure.None, relationType, stackTypeCodes, graph);
    }

    private sealed record StackChange(
        TrackStackAssignmentFailure LoadFailure,
        string RelationType,
        string[] StackTypeCodes,
        TrackStackGraph Graph)
    {
        public static StackChange Failed(TrackStackAssignmentFailure failure)
        {
            return new StackChange(failure, string.Empty, [], new TrackStackGraph([], []));
        }
    }
}
