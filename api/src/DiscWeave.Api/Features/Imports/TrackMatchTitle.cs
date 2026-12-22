using System.Text.RegularExpressions;
using DiscWeave.Application.Catalog.OriginalDiscovery;
using DiscWeave.Domain.Catalog;

namespace DiscWeave.Api.Features.Imports;

/// <summary>Title keys used to match import rows with catalog tracks.</summary>
internal static partial class TrackMatchTitle
{
    /// <summary>The whole title, ignoring case, quotes, and punctuation.</summary>
    public static string ExactKey(string title)
    {
        string key = OriginalDiscoveryTextNormalizer.ForTitleKey(title);
        return key.Length > 0 ? key : OriginalDiscoveryTextNormalizer.ForParserToken(title);
    }

    /// <summary>
    /// The title without "(Original Mix)" and "(feat. X)", which name the same recording.
    /// Remixes and other versions keep their text and stay different.
    /// </summary>
    public static string VariantKey(string title)
    {
        string stripped = NeutralSuffix().Replace(title, " ");
        return ExactKey(string.IsNullOrWhiteSpace(stripped) ? title : stripped);
    }

    /// <summary>The version of a track without a title; empty when it has none.</summary>
    public static string NoTitleVersionKey(string title)
    {
        return OriginalDiscoveryTextNormalizer.ForTitleKey(UntitledTrackTitle.VersionText(title));
    }

    [GeneratedRegex(
        @"[(\[]\s*(?:original\s+mix|(?:feat|ft|featuring)\b[^)\]]*)\s*[)\]]",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex NeutralSuffix();
}
