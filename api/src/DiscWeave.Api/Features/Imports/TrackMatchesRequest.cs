namespace DiscWeave.Api.Features.Imports;

/// <summary>A provider tracklist to look up in the collection before it becomes part of a draft.</summary>
public sealed record TrackMatchesRequest(
    bool IsVariousArtists,
    IReadOnlyList<ReleaseImportArtistCreditRequest>? ArtistCredits,
    IReadOnlyList<TrackMatchesTrackRequest>? Tracks);

public sealed record TrackMatchesTrackRequest(
    string Title,
    int? DurationSeconds,
    IReadOnlyList<ReleaseImportArtistCreditRequest>? ArtistCredits,
    bool InheritReleaseArtistCredits);
