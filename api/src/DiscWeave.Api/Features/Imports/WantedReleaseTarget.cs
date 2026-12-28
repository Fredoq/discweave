using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Api.Features.Imports;

/// <summary>A Wanted release that receives imported files, with the tracklist row of each file.</summary>
internal sealed record WantedReleaseTarget(
    Release Release,
    IReadOnlyDictionary<ReleaseImportDraftTrackId, ReleaseTrack> RowsByDraftTrackId)
{
    /// <summary>
    /// The row that takes the file unchanged. It is null when the row is missing, when it has no
    /// catalog track yet, or when the collector linked the file to another track.
    /// </summary>
    public ReleaseTrack? KeptRow(ReleaseImportDraftTrack draftTrack)
    {
        ReleaseTrack? row = RowsByDraftTrackId.GetValueOrDefault(draftTrack.Id);
        bool isKept = draftTrack.TrackMode switch
        {
            ReleaseImportTrackMode.ReleaseOnly => true,
            ReleaseImportTrackMode.Link => row?.TrackId == draftTrack.SelectedTrackId,
            ReleaseImportTrackMode.Create => row?.TrackId is not null,
            _ => throw new InvalidOperationException("Release import track mode is not supported")
        };

        return isKept ? row : null;
    }
}
