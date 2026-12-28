namespace DiscWeave.Api.Features.Labels;

public sealed record LabelDiscogsCatalogMatch
{
    public LabelDiscogsCatalogMatch(Guid releaseId, string title, bool inCollection, bool wanted, IReadOnlyList<string> catalogNumbers)
    {
        ReleaseId = releaseId;
        Title = title;
        InCollection = inCollection;
        Wanted = wanted;
        CatalogNumbers = catalogNumbers;
    }

    public Guid ReleaseId { get; init; }

    public string Title { get; init; }

    public bool InCollection { get; init; }

    public bool Wanted { get; init; }

    public IReadOnlyList<string> CatalogNumbers { get; init; }
}
