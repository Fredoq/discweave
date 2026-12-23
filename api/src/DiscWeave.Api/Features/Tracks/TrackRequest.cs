using DiscWeave.Api.Features.ExternalSources;

namespace DiscWeave.Api.Features.Tracks;

public sealed record TrackRequest
{
    public string Title { get; init; } = string.Empty;

    public bool? HasNoTitle { get; init; }

    public int? DurationSeconds { get; init; }

    public int? VersionYear { get; init; }

    public bool IsOriginal { get; init; }

    public IReadOnlyList<string> Genres { get; init; } = [];

    public IReadOnlyList<string> Tags { get; init; } = [];

    public IReadOnlyList<ExternalSourceReferenceRequest>? ExternalSources { get; init; }

    public IReadOnlyList<TrackCreditRequest> Credits { get; init; } = [];

    public IReadOnlyList<TrackReleaseAppearanceRequest> ReleaseAppearances { get; init; } = [];
}

public sealed record TrackReleaseAppearanceRequest(Guid ReleaseId, int Position, string? Disc, string? Side);
