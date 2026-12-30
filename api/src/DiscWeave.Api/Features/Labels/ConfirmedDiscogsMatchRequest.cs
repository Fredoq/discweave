namespace DiscWeave.Api.Features.Labels;

public sealed record ConfirmedDiscogsMatchRequest(Guid ReleaseId, string? ExternalId);
