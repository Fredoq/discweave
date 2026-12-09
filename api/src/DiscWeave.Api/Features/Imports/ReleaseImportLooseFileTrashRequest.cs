namespace DiscWeave.Api.Features.Imports;

public sealed record ReleaseImportLooseFileTrashRequest(IReadOnlyList<Guid>? CandidateIds);
