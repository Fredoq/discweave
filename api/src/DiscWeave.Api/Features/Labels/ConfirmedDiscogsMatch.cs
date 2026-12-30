namespace DiscWeave.Api.Features.Labels;

/// <summary>The collector's answer that a Discogs release is the same release as a recorded one.</summary>
public sealed record ConfirmedDiscogsMatch(string ExternalId, Guid ReleaseId);
