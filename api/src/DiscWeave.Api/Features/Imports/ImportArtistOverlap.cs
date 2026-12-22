namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// How the main artists of two tracks overlap. IsFull means the same set of main artists;
/// ViaAlias means the shared artists were found only through an alias.
/// </summary>
internal sealed record ImportArtistOverlap(bool IsFull, bool ViaAlias, IReadOnlyList<string> SharedNames);
