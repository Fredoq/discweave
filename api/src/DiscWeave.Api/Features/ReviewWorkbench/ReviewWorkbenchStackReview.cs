namespace DiscWeave.Api.Features.ReviewWorkbench;

/// <summary>
/// What a client needs to put one of the reviewed tracks into a stack. It describes the
/// current catalog and is never stored with the issue.
/// </summary>
public sealed record ReviewWorkbenchStackReview
{
    /// <summary>The remix or version to add. Null when the user picks it.</summary>
    public Guid? SourceTrackId { get; init; }

    public string? SuggestedRelationTypeCode { get; init; }

    /// <summary>The only safe original. Null when the user has to choose.</summary>
    public Guid? SuggestedOriginalTrackId { get; init; }

    public required IReadOnlyList<RelationTypeOption> RelationTypes { get; init; }

    public required IReadOnlyList<StackTrack> Tracks { get; init; }

    public sealed record RelationTypeOption(string Code, string Name);

    /// <param name="TrackId">The reviewed track.</param>
    /// <param name="CanJoinStack">Whether the track is outside every stack and can be added to one.</param>
    /// <param name="Root">The track that new members are linked to. Null when its links form a cycle.</param>
    public sealed record StackTrack(Guid TrackId, bool CanJoinStack, StackRoot? Root);

    public sealed record StackRoot(Guid TrackId, string Title, bool IsOriginal, bool HasMembers);
}
