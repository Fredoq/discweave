namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// A catalog track offered for an import row, with enough detail to recognize it.
/// Match is "exact" or "possible" for automatic matches, "linked" for a selected track
/// that no longer matches the row, and "search" for manual search results. Reason is
/// "titleAndArtists", "sharedArtist", "titleVariant", "noTitle", or "remixerCredit" for
/// automatic matches. HasFile tells whether a digital copy in the collection has a file for it.
/// </summary>
public sealed record TrackMatchResponse(
    Guid Id,
    string Name,
    bool HasNoTitle,
    string Match,
    string? Reason,
    IReadOnlyList<string> SharedArtists,
    bool ViaAlias,
    IReadOnlyList<string> Artists,
    int? VersionYear,
    int? DurationSeconds,
    TrackMatchReleaseResponse? Release,
    bool HasFile);

public sealed record TrackMatchReleaseResponse(Guid Id, string Title, int Position, string? Disc, string? Side);
