namespace DiscWeave.Api.Features.Imports;

/// <summary>A Wanted release that the files of an import draft probably belong to.</summary>
public sealed record WantedReleaseMatchResponse(
    Guid ReleaseId,
    string Title,
    IReadOnlyList<string> ArtistNames,
    int? Year,
    IReadOnlyList<string> WantedMediums,
    bool IsSameDiscogsRelease,
    int MatchedTrackCount,
    int IncludedTrackCount);
