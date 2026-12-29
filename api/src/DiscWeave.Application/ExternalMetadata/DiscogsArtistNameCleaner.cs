using System.Text.RegularExpressions;

namespace DiscWeave.Application.ExternalMetadata;

public static partial class DiscogsArtistNameCleaner
{
    public static string Clean(string? name)
    {
        string trimmed = name?.Trim() ?? string.Empty;
        if (trimmed.Length == 0)
        {
            return string.Empty;
        }

        string cleaned = DiscogsDisambiguationSuffix().Replace(trimmed, string.Empty).Trim();
        return cleaned.Length == 0 ? trimmed : cleaned;
    }

    /// <summary>Removes the suffix from every artist of a joined credit, such as "A (2) / B (3)".</summary>
    public static string CleanAll(string credit)
    {
        return DiscogsDisambiguationSuffixes().Replace(credit, string.Empty).Trim();
    }

    [GeneratedRegex(@"\s+\([1-9]\d*\)$", RegexOptions.CultureInvariant)]
    private static partial Regex DiscogsDisambiguationSuffix();

    [GeneratedRegex(@"\s+\([1-9]\d*\)(?=[\s,]|$)", RegexOptions.CultureInvariant)]
    private static partial Regex DiscogsDisambiguationSuffixes();
}
