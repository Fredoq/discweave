using System.Text.RegularExpressions;
using DiscWeave.Application.Catalog.OriginalDiscovery;
using DiscWeave.Domain.Catalog;

namespace DiscWeave.Api.Features.Imports;

/// <summary>Title keys used to match import rows with catalog tracks.</summary>
internal static partial class TrackMatchTitle
{
    /// <summary>The whole title, ignoring case, quotes, apostrophes, and punctuation.</summary>
    public static string ExactKey(string title)
    {
        string key = OriginalDiscoveryTextNormalizer.ForTitleKey(Apostrophe().Replace(title, string.Empty));
        return key.Length > 0 ? key : OriginalDiscoveryTextNormalizer.ForParserToken(title);
    }

    /// <summary>
    /// The title without "Original Mix" and "feat. X", which name the same recording, and
    /// with one spelling of version words such as "Rmx". Other versions stay different.
    /// </summary>
    public static string VariantKey(string title)
    {
        string stripped = UnbracketedFeaturing().Replace(NeutralSuffix().Replace(title, " "), " ");
        return WithSameSpelling(ExactKey(string.IsNullOrWhiteSpace(stripped) ? title : stripped));
    }

    /// <summary>The version of a track without a title; empty when it has none.</summary>
    public static string NoTitleVersionKey(string title)
    {
        string version = Apostrophe().Replace(UntitledTrackTitle.VersionText(title), string.Empty);
        return WithSameSpelling(OriginalDiscoveryTextNormalizer.ForTitleKey(version));
    }

    /// <summary>
    /// Also treats "X Mix" and "X Remix" as one name. Both can exist as different
    /// recordings, so a match by this key alone needs the same length.
    /// </summary>
    public static string LooseKey(string key)
    {
        return RemixWord().Replace(key, "mix");
    }

    private static string WithSameSpelling(string key)
    {
        string spelled = RmxWord().Replace(key, "remix");
        spelled = ReEditWord().Replace(spelled, "re$1");
        spelled = AcapellaWord().Replace(spelled, "acapella");
        // Punctuation is already gone, so 12" and 12'' have become a bare 12.
        spelled = TwelveInch().Replace(spelled, "12");
        return spelled.Replace('ё', 'е');
    }

    [GeneratedRegex(
        @"[(\[]\s*(?:original(?:\s+(?:mix|version))?|(?:feat|ft|featuring)\b[^)\]]*)\s*[)\]]",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex NeutralSuffix();

    // A title that starts with "Feat." keeps it: that is the title itself.
    [GeneratedRegex(
        @"(?<=\S)\s+(?:(?:feat|ft)\b\.?|featuring\b)\s*[^(\[]+",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex UnbracketedFeaturing();

    // A stray space before a contraction, as in "We 'll", belongs to the apostrophe.
    [GeneratedRegex(
        @"\s*['’‘ʼ`´](?=(?:s|t|d|m|ll|re|ve)\b)|['’‘ʼ`´]",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Apostrophe();

    [GeneratedRegex(@"\brmx\b")]
    private static partial Regex RmxWord();

    [GeneratedRegex(@"\bremix\b")]
    private static partial Regex RemixWord();

    [GeneratedRegex(@"\bre (edit|work|vised)\b")]
    private static partial Regex ReEditWord();

    [GeneratedRegex(@"\b(?:a\s?cappella|a\s?capella|accapella)\b")]
    private static partial Regex AcapellaWord();

    [GeneratedRegex(@"\b12 ?inch\b")]
    private static partial Regex TwelveInch();
}
