namespace DiscWeave.Api.Features.Tracks;

/// <summary>
/// Keeps the rating that the given selected record has for the criterion.
/// </summary>
public sealed record TrackMergeRatingSelection(Guid CriterionId, Guid TrackId);
