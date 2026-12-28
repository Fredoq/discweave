namespace DiscWeave.Api.Features.Labels;

public sealed record FollowedLabelsResponse(IReadOnlyList<Guid> LabelIds);
