namespace DiscWeave.Api.Features.Tracks;

public sealed record TrackMergeRatingOptionResponse(int Value, bool IsStandout, IReadOnlyList<Guid> TrackIds);
