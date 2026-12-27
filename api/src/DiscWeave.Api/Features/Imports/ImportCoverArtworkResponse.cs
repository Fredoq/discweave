namespace DiscWeave.Api.Features.Imports;

public sealed record ImportCoverArtworkResponse
{
    public ImportCoverArtworkResponse(ImportCoverImageResponse? selected, IReadOnlyList<ImportCoverImageResponse> candidates, bool canEdit, IReadOnlyList<string> warnings, long externalReviewRevision)
    {
        Selected = selected;
        Candidates = candidates;
        CanEdit = canEdit;
        Warnings = warnings;
        ExternalReviewRevision = externalReviewRevision;
    }

    public ImportCoverImageResponse? Selected { get; init; }

    public IReadOnlyList<ImportCoverImageResponse> Candidates { get; init; }

    public bool CanEdit { get; init; }

    public IReadOnlyList<string> Warnings { get; init; }

    /// <summary>Choosing a cover changes the draft revision that the next save must send.</summary>
    public long ExternalReviewRevision { get; init; }
}
