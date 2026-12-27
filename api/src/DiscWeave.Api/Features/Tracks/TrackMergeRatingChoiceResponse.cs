namespace DiscWeave.Api.Features.Tracks;

/// <summary>
/// A rating criterion the selected records disagree on. The first option belongs to the keeper when the keeper is rated.
/// </summary>
public sealed record TrackMergeRatingChoiceResponse(
    Guid CriterionId,
    string CriterionName,
    IReadOnlyList<TrackMergeRatingOptionResponse> Options);
