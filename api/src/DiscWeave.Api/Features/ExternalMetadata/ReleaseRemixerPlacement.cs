using System.Text.RegularExpressions;
using DiscWeave.Application.Catalog.OriginalDiscovery;
using DiscWeave.Application.ExternalMetadata;

namespace DiscWeave.Api.Features.ExternalMetadata;

/// <summary>
/// Places remixers that the provider credits on the whole release: on the tracks the credit
/// lists, otherwise on the tracks whose title names the remixer, otherwise on the release.
/// </summary>
internal sealed partial class ReleaseRemixerPlacement
{
    private readonly List<ExternalMetadataReleaseCredit> _releaseCredits;
    private readonly ILookup<int, ExternalMetadataReleaseCredit> _trackCredits;

    public ReleaseRemixerPlacement(ExternalMetadataReleaseDetail detail)
    {
        var releaseCredits = new List<ExternalMetadataReleaseCredit>();
        var trackCredits = new List<(int Index, ExternalMetadataReleaseCredit Credit)>();
        foreach (ExternalMetadataReleaseCredit credit in detail.Credits
            .Where(credit => IsReleaseLevel(credit) && IsRemixer(credit)))
        {
            // Only the remix part of a role such as "Producer, Remix [Additional]" is placed.
            ExternalMetadataReleaseCredit remixer = credit with { Role = "Remix" };
            int[] tracks = ListedTracks(credit.Tracks, detail.Tracklist);
            tracks = tracks.Length > 0 ? tracks : TracksNaming(credit, detail.Tracklist);
            if (tracks.Length == 0)
            {
                releaseCredits.Add(remixer);
            }

            trackCredits.AddRange(tracks
                .Where(index => !detail.Credits.Any(own => IsSameRemixer(own, credit, detail.Tracklist[index])))
                .Select(index => (index, remixer)));
        }

        // "Remix" and "Remix [Additional]" by one artist are one remixer credit.
        _releaseCredits = [.. releaseCredits.DistinctBy(ArtistKey)];
        _trackCredits = trackCredits
            .DistinctBy(item => (item.Index, ArtistKey(item.Credit)))
            .ToLookup(item => item.Index, item => item.Credit);
    }

    /// <summary>Remixers that no track could be found for.</summary>
    public IReadOnlyList<ExternalMetadataReleaseCredit> ForRelease => _releaseCredits;

    public IEnumerable<ExternalMetadataReleaseCredit> ForTrack(int index)
    {
        return _trackCredits[index];
    }

    public static bool TrackCreditMatches(ExternalMetadataReleaseCredit credit, ExternalMetadataReleaseTrack track)
    {
        return !IsReleaseLevel(credit) &&
            (string.IsNullOrWhiteSpace(credit.TrackPosition) ||
                string.Equals(credit.TrackPosition, track.Position, StringComparison.OrdinalIgnoreCase)) &&
            (string.IsNullOrWhiteSpace(credit.TrackTitle) ||
                string.Equals(credit.TrackTitle, track.Title, StringComparison.OrdinalIgnoreCase));
    }

    private static string ArtistKey(ExternalMetadataReleaseCredit credit)
    {
        return credit.Source is { } source ? $"id:{source.ExternalId}" : $"name:{credit.Name.ToUpperInvariant()}";
    }

    private static bool IsReleaseLevel(ExternalMetadataReleaseCredit credit)
    {
        return string.IsNullOrWhiteSpace(credit.TrackPosition) && string.IsNullOrWhiteSpace(credit.TrackTitle);
    }

    private static bool IsSameRemixer(
        ExternalMetadataReleaseCredit own,
        ExternalMetadataReleaseCredit credit,
        ExternalMetadataReleaseTrack track)
    {
        return TrackCreditMatches(own, track) &&
            IsRemixer(own) &&
            (own.Source is { } ownSource && credit.Source is { } source
                ? ownSource.ExternalId == source.ExternalId
                : string.Equals(own.Name, credit.Name, StringComparison.OrdinalIgnoreCase));
    }

    private static bool IsRemixer(ExternalMetadataReleaseCredit credit)
    {
        return RoleSeparator().Split(credit.Role).Any(part => RemixRole().IsMatch(part.Trim()));
    }

    /// <summary>Indexes of the tracks in a list of positions such as "A1, B1 to B3".</summary>
    private static int[] ListedTracks(string? positions, IReadOnlyList<ExternalMetadataReleaseTrack> tracklist)
    {
        var indexes = new SortedSet<int>();
        foreach (string part in (positions ?? string.Empty)
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            string[] ends = RangeSeparator().Split(part);
            int first = IndexOf(ends[0]);
            int last = IndexOf(ends[^1]);
            if (first >= 0 && last >= first)
            {
                indexes.UnionWith(Enumerable.Range(first, last - first + 1));
            }
        }

        return [.. indexes];

        int IndexOf(string position)
        {
            return Enumerable.Range(0, tracklist.Count)
                .Where(index => string.Equals(tracklist[index].Position, position, StringComparison.OrdinalIgnoreCase))
                .DefaultIfEmpty(-1)
                .First();
        }
    }

    private static int[] TracksNaming(
        ExternalMetadataReleaseCredit credit,
        IReadOnlyList<ExternalMetadataReleaseTrack> tracklist)
    {
        string[] names =
        [
            .. new[] { credit.Name, credit.CreditedAs ?? string.Empty }
                .Select(OriginalDiscoveryTextNormalizer.ForArtistKey)
                .Where(name => name.Length > 0)
                .Distinct(StringComparer.Ordinal)
        ];

        // Spaces around both sides keep "Shed" from matching "Finished".
        return
        [
            .. Enumerable.Range(0, tracklist.Count).Where(index =>
            {
                string title = $" {OriginalDiscoveryTextNormalizer.ForTitleKey(tracklist[index].Title)} ";
                return names.Any(name => title.Contains($" {name} ", StringComparison.Ordinal));
            })
        ];
    }

    [GeneratedRegex(@",(?![^\[\]()]*[\])])")]
    private static partial Regex RoleSeparator();

    [GeneratedRegex(@"^(?:remix|remixed by|remixer)\s*(?:[\[(].*)?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex RemixRole();

    [GeneratedRegex(@"\s+to\s+", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex RangeSeparator();
}
