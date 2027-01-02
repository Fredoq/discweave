using System.Text.RegularExpressions;
using DiscWeave.Application.ExternalMetadata;

namespace DiscWeave.Infrastructure.ExternalMetadata.Discogs;

public sealed partial class DiscogsExternalMetadataProvider
{
    private static ExternalMetadataReleaseTrack[] MapReleaseTracklist(IReadOnlyList<DiscogsTrackResponse>? tracklist)
    {
        if (tracklist is null)
        {
            return [];
        }

        var tracks = new List<ExternalMetadataReleaseTrack>();
        string? currentDisc = null;
        string? currentSide = null;

        foreach (DiscogsTrackResponse row in TracklistRows(tracklist))
        {
            if (IsHeadingRow(row))
            {
                string? heading = EmptyToNull(row.Title);
                if (heading is null)
                {
                    continue;
                }

                string? side = SideFromHeading(heading);
                if (side is null)
                {
                    currentDisc = heading;
                    currentSide = null;
                }
                else
                {
                    currentSide = side;
                }

                continue;
            }

            tracks.Add(MapReleaseTrack(row, currentDisc, currentSide ?? SideFromTrackPosition(row.Position)));
        }

        return [.. tracks];
    }

    /// <summary>
    /// An index row without its own position only names a group; its sub-tracks are the tracks.
    /// </summary>
    private static IEnumerable<DiscogsTrackResponse> TracklistRows(IReadOnlyList<DiscogsTrackResponse> tracklist)
    {
        return tracklist.SelectMany(row =>
            row.SubTracks is { Length: > 0 } subTracks && string.IsNullOrWhiteSpace(row.Position)
                ? subTracks.Select(track => track.Artists is { Length: > 0 } ? track : track with { Artists = row.Artists })
                : [row]);
    }

    /// <summary>A group with its own position is one track, so it also carries the credits of its parts.</summary>
    private static IEnumerable<DiscogsNamedResource> CreditedArtists(DiscogsTrackResponse track)
    {
        return (track.ExtraArtists ?? [])
            .Concat((track.SubTracks ?? []).SelectMany(part => part.ExtraArtists ?? []))
            .DistinctBy(artist => (artist.Id, artist.Name, artist.Role));
    }

    /// <summary>
    /// A group with its own position is one track, so in a list such as "A1 to A3, B" the
    /// positions of its parts become the position of the group.
    /// </summary>
    private static string? WithGroupPositions(string? positions, IReadOnlyList<DiscogsTrackResponse> tracklist)
    {
        ILookup<string, string> groups = TracklistRows(tracklist)
            .SelectMany(row => (row.SubTracks ?? []).Select(part => (Part: part.Position?.Trim(), Group: row.Position?.Trim())))
            .Where(item => !string.IsNullOrEmpty(item.Part) && !string.IsNullOrEmpty(item.Group))
            .ToLookup(item => item.Part!, item => item.Group!, StringComparer.OrdinalIgnoreCase);

        return positions is null
            ? null
            : ListedPositionRegex().Replace(positions, match => groups[match.Value].FirstOrDefault() ?? match.Value);
    }

    private static ExternalMetadataReleaseTrack MapReleaseTrack(DiscogsTrackResponse track, string? disc, string? side)
    {
        return new ExternalMetadataReleaseTrack(
            track.Title ?? string.Empty,
            EmptyToNull(track.Position),
            ParseDuration(track.Duration),
            ArtistNames(track.Artists),
            disc,
            side,
            ArtistReferences(track.Artists));
    }

    private static bool IsTrackRow(DiscogsTrackResponse track)
    {
        return !string.Equals(track.Type, "heading", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsHeadingRow(DiscogsTrackResponse track)
    {
        return string.Equals(track.Type, "heading", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsCompleteTracklist(
        IReadOnlyList<DiscogsTrackResponse>? tracklist)
    {
        return tracklist is not null &&
            !tracklist.Any(IsUnsupportedTracklistShape) &&
            tracklist
                .Where(IsTrackRow)
                .All(row =>
                    !string.IsNullOrWhiteSpace(row.Title) &&
                    !string.IsNullOrWhiteSpace(row.Position));
    }

    private static bool IsUnsupportedTracklistShape(
        DiscogsTrackResponse row)
    {
        return string.Equals(
                row.Type,
                "index",
                StringComparison.OrdinalIgnoreCase) ||
            row.SubTracks is { Length: > 0 };
    }

    private static string? SideFromHeading(string heading)
    {
        Match match = SideHeadingRegex().Match(heading);
        return match.Success ? match.Groups["side"].Value.Trim() : null;
    }

    private static string? SideFromTrackPosition(string? position)
    {
        if (string.IsNullOrWhiteSpace(position))
        {
            return null;
        }

        Match match = TrackPositionSideRegex().Match(position.Trim());
        return match.Success ? match.Groups["side"].Value.ToUpperInvariant() : null;
    }

    [GeneratedRegex("[^\\s,]+", RegexOptions.CultureInvariant)]
    private static partial Regex ListedPositionRegex();

    [GeneratedRegex("^side\\s+(?<side>[A-Za-z0-9]+)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex SideHeadingRegex();

    [GeneratedRegex("^(?<side>[A-Za-z])\\d+", RegexOptions.CultureInvariant)]
    private static partial Regex TrackPositionSideRegex();
}
