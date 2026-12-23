using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;

namespace DiscWeave.Api.Features.Imports;

/// <summary>Possible base tracks: rows of the same draft first, then catalog tracks.</summary>
internal sealed record ImportRelationTargets(
    IReadOnlyList<ReleaseImportDraftTrack> DraftTracks,
    IReadOnlyList<Track> CatalogTracks)
{
    public bool IsEmpty => DraftTracks.Count == 0 && CatalogTracks.Count == 0;

    /// <summary>
    /// The base track that is safe to preselect. An untitled base must be the only one
    /// on the same release; a titled base must be the only candidate anywhere.
    /// </summary>
    public ReleaseImportRelationSuggestionEndpoint? Preselected(bool hasNoTitle)
    {
        return (DraftTracks.Count, CatalogTracks.Count) switch
        {
            (1, 0) => ReleaseImportRelationSuggestionEndpoint.ForDraftTrack(DraftTracks[0].Id),
            (1, _) when hasNoTitle => ReleaseImportRelationSuggestionEndpoint.ForDraftTrack(DraftTracks[0].Id),
            (0, 1) when !hasNoTitle => ReleaseImportRelationSuggestionEndpoint.ForExistingTrack(CatalogTracks[0].Id),
            _ => null
        };
    }
}
