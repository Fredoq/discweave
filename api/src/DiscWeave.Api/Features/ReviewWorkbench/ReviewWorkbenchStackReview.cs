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

    /// <summary>The members that move together with the source when it is the root of its own stack.</summary>
    public IReadOnlyList<StackMember> SourceMembers { get; init; } = [];

    public required IReadOnlyList<RelationTypeOption> RelationTypes { get; init; }

    public required IReadOnlyList<StackTrack> Tracks { get; init; }

    public sealed record RelationTypeOption(string Code, string Name);

    /// <param name="TrackId">The reviewed track.</param>
    /// <param name="CanJoinStack">Whether the track is outside every stack and can be added to one.</param>
    /// <param name="Root">The track that new members are linked to. Null when its links form a cycle.</param>
    public sealed record StackTrack(Guid TrackId, bool CanJoinStack, StackRoot? Root);

    /// <summary>A member of the source stack. The remixers are null when none are credited.</summary>
    public sealed record StackMember(Guid TrackId, string Title, string RelationTypeCode, string? Remixers);

    public sealed record StackRoot(Guid TrackId, string Title, bool IsOriginal, bool HasMembers);
}
