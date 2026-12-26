using DiscWeave.Domain.Ratings;
using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Api.Features.Tracks;

internal sealed partial class TrackMergePlan
{
    /// <summary>
    /// Requires exactly one existing rating for every criterion where the selected records differ.
    /// </summary>
    public bool AcceptsRatingSelections(IReadOnlyList<TrackMergeRatingSelection>? selections)
    {
        return selections is not null && selections.Count == RatingChoices.Count
            && RatingChoices.All(choice => selections.Any(selection => selection is not null
                && selection.CriterionId == choice.CriterionId
                && choice.Options.Any(option => option.TrackIds.Contains(selection.TrackId))));
    }

    private List<TrackMergeRatingChoiceResponse> FindRatingChoices()
    {
        var differing = GroupRatings()
            .Where(group => group.Select(rating => (rating.Rating.Value, rating.IsStandout)).Distinct().Skip(1).Any())
            .ToDictionary(group => group[0].CriterionId);
        return [.. _ratingCriteria.Where(criterion => differing.ContainsKey(criterion.Id))
            .OrderBy(criterion => criterion.SortOrder).ThenBy(criterion => criterion.Name, StringComparer.Ordinal)
            .Select(criterion => new TrackMergeRatingChoiceResponse(criterion.Id.Value, criterion.Name,
                [.. differing[criterion.Id].GroupBy(rating => (rating.Rating.Value, rating.IsStandout))
                    .Select(option => new TrackMergeRatingOptionResponse(option.Key.Value, option.Key.IsStandout,
                        [.. option.Select(rating => RatedTrack(rating).Value)]))]))];
    }

    private static void ApplyRatingSelections(RatingValue[][] ratingGroups, IReadOnlyList<TrackMergeRatingSelection> selections)
    {
        foreach (TrackMergeRatingSelection selection in selections)
        {
            RatingValue[] group = ratingGroups.Single(group => group[0].CriterionId.Value == selection.CriterionId);
            RatingValue chosen = group.Single(rating => RatedTrack(rating).Value == selection.TrackId);
            group[0].UpdateRating(Rating.FromValue(chosen.Rating.Value), chosen.IsStandout);
        }
    }

    private static TrackId RatedTrack(RatingValue rating)
    {
        return ((TrackRatingTarget)rating.Target).TrackId;
    }
}
