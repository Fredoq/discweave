namespace DiscWeave.Api.Features.Imports;

/// <summary>The draft to confirm and the Wanted release that receives its files, if one is chosen.</summary>
public sealed record ReleaseImportConfirmationSelection(Guid SessionId, Guid DraftId, Guid? WantedReleaseId);
