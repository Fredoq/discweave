namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// A release in Wanted, or one in the collection that misses these files, that the files of an
/// import draft probably belong to. WantedMediums is empty for a release in the collection.
/// </summary>
public sealed record WantedReleaseMatchResponse(
    Guid ReleaseId,
    string Title,
    IReadOnlyList<string> ArtistNames,
    int? Year,
    IReadOnlyList<string> WantedMediums,
    bool IsSameDiscogsRelease,
    int MatchedTrackCount,
    int IncludedTrackCount,
    bool HasDigitalCopy);
