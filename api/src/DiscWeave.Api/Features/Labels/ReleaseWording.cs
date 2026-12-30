using System.Globalization;
using System.Text;
using DiscWeave.Application.ExternalMetadata;

namespace DiscWeave.Api.Features.Labels;

/// <summary>Loose wording checks, used only for releases that already share a label and a catalog number or its base.</summary>
public static class ReleaseWording
{
    private static readonly HashSet<string> TitleFillers =
        ["A", "ALBUM", "AN", "AND", "EP", "FEAT", "FT", "LP", "MIX", "OF", "ORIGINAL", "PART", "PT", "REMIX", "REMIXES", "SINGLE", "THE", "VERSION", "VOL", "VOLUME"];

    private static readonly HashSet<string> ArtistFillers = ["AND", "DJ", "FEAT", "FT", "THE", "VS"];

    /// <summary>At least half of the words of the shorter title are in the other one.</summary>
    public static bool HasSimilarTitle(string first, string second)
    {
        HashSet<string> left = Words(first, TitleFillers);
        HashSet<string> right = Words(second, TitleFillers);
        int shared = left.Count(right.Contains);
        return shared > 0 && shared * 2 >= Math.Min(left.Count, right.Count);
    }

    /// <summary>One name contains every word of the other, as in "Garnier*" and "Laurent Garnier".</summary>
    public static bool HasSimilarArtist(string first, string second)
    {
        HashSet<string> left = Words(DiscogsArtistNameCleaner.CleanAll(first), ArtistFillers);
        HashSet<string> right = Words(DiscogsArtistNameCleaner.CleanAll(second), ArtistFillers);
        return left.Count > 0 && right.Count > 0 && (left.IsSubsetOf(right) || right.IsSubsetOf(left));
    }

    private static HashSet<string> Words(string value, HashSet<string> fillers)
    {
        IEnumerable<char> letters = value.Normalize(NormalizationForm.FormKD)
            .Where(character => CharUnicodeInfo.GetUnicodeCategory(character) != UnicodeCategory.NonSpacingMark)
            .Select(character => char.IsLetterOrDigit(character) ? char.ToUpperInvariant(character) : ' ');
        string[] words = string.Concat(letters).Split(' ', StringSplitOptions.RemoveEmptyEntries);
        HashSet<string> significant = [.. words.Where(word => !fillers.Contains(word))];
        return significant.Count > 0 ? significant : [.. words];
    }
}
