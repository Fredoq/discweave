namespace DiscWeave.Api.Features.Labels;

public sealed record LabelCatalogNumberResponse(bool Changed, IReadOnlyList<string> CatalogNumbers);
