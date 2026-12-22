using DiscWeave.Domain.Catalog;

namespace DiscWeave.Api.Features.Tracks;

/// <summary>
/// Applies the optional "No title" marker of a request. Without a marker, the title
/// text decides, so clients that do not send the marker keep working.
/// </summary>
internal static class TrackTitleMarker
{
    public static void Rename(Track track, string title, bool? hasNoTitle)
    {
        if (hasNoTitle is { } marker)
        {
            track.Rename(title, marker);
        }
        else
        {
            track.Rename(title);
        }
    }

    public static ReleaseTrack Apply(ReleaseTrack releaseOnlyRow, bool? hasNoTitle)
    {
        return hasNoTitle is { } marker ? releaseOnlyRow.MarkNoTitle(marker) : releaseOnlyRow;
    }
}
