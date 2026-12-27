namespace DiscWeave.Api.Features.ReviewWorkbench;

internal static class ReviewWorkbenchSourceDetectors
{
    public const string CatalogQuality = "catalogQuality";
    public const string TrackRelationRules = "trackRelationRules";

    /// <summary>Retired: import notices no longer enter the queue, but their stored triage records remain.</summary>
    public const string ImportReview = "importReview";
}
