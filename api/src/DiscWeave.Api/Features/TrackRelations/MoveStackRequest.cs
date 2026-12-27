namespace DiscWeave.Api.Features.TrackRelations;

internal sealed class MoveStackRequest
{
    public Guid SourceTrackId { get; init; }
    public Guid TargetTrackId { get; init; }
    public string Type { get; init; } = string.Empty;
    public bool MarkTargetAsOriginal { get; init; }

    /// <summary>Every member the user saw in the source stack. A different set is a conflict.</summary>
    public IReadOnlyList<Guid>? MemberTrackIds { get; init; }
}
