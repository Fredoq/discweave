using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;

namespace DiscWeave.Api.Features.Imports;

internal static partial class ReleaseImportResponseMapper
{
    private sealed class RelationTargetLookup
    {
        private readonly Dictionary<Guid, ReleaseImportDraftTrack> _draftTracksById;
        private readonly ImportRelationTargetLookup _targets;

        private RelationTargetLookup(
            Dictionary<Guid, ReleaseImportDraftTrack> draftTracksById,
            ImportRelationTargetLookup targets)
        {
            _draftTracksById = draftTracksById;
            _targets = targets;
        }

        public static async Task<RelationTargetLookup> LoadAsync(
            DiscWeaveDbContext context,
            CollectionId collectionId,
            IReadOnlyList<ReleaseImportDraft> drafts,
            IReadOnlyList<ReleaseImportDraftTrack> draftTracks,
            IReadOnlyList<Track> existingTracks,
            ImportMainArtistLookup artists,
            CancellationToken cancellationToken)
        {
            return new RelationTargetLookup(
                draftTracks.ToDictionary(track => track.Id.Value),
                await ImportRelationTargetLookup.LoadAsync(
                    context,
                    collectionId,
                    drafts,
                    [.. draftTracks.Where(IsCatalogTrackCandidate)],
                    existingTracks,
                    artists,
                    cancellationToken));
        }

        public IReadOnlyList<ReleaseImportRelationSuggestionEndpointResponse> ForSuggestion(ReleaseImportRelationSuggestionPayload payload)
        {
            if (!TryTokenTrack(payload.Source, out ReleaseImportDraftTrack? tokenTrack, out RelationSuggestionAnalyzer.TitleToken? titleToken) &&
                !TryTokenTrack(payload.Target, out tokenTrack, out titleToken))
            {
                return [];
            }

            if (tokenTrack is null || titleToken is null)
            {
                return [];
            }

            ImportRelationTargets targets = _targets.Find(tokenTrack, titleToken.BaseTitle);
            return
            [
                .. targets.DraftTracks.Select(track =>
                    new ReleaseImportRelationSuggestionEndpointResponse("draftTrack", track.Id.Value)),
                .. targets.CatalogTracks.Select(track =>
                    new ReleaseImportRelationSuggestionEndpointResponse("existingTrack", track.Id.Value))
            ];
        }

        private bool TryTokenTrack(
            ReleaseImportRelationSuggestionEndpoint? endpoint,
            out ReleaseImportDraftTrack? tokenTrack,
            out RelationSuggestionAnalyzer.TitleToken? titleToken)
        {
            if (endpoint?.Kind == ReleaseImportRelationSuggestionEndpointKind.DraftTrack &&
                _draftTracksById.TryGetValue(endpoint.TrackId, out ReleaseImportDraftTrack? draftTrack) &&
                IsCatalogTrackCandidate(draftTrack) &&
                RelationSuggestionAnalyzer.TrySplitLastParenthetical(draftTrack.Title) is { } token)
            {
                tokenTrack = draftTrack;
                titleToken = token;
                return true;
            }

            tokenTrack = null;
            titleToken = null;
            return false;
        }

        private static bool IsCatalogTrackCandidate(ReleaseImportDraftTrack track)
        {
            return !track.IsSkipped && track.TrackMode != ReleaseImportTrackMode.ReleaseOnly;
        }
    }
}
