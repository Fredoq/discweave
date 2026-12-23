namespace DiscWeave.Domain.Catalog;

/// <summary>
/// Reads titles of tracks that have no real title. The written text, such as
/// "Untitled (Siriusmo Remix)", is always kept as is for files, tags, and exports.
/// </summary>
public static class UntitledTrackTitle
{
    private const string Placeholder = "untitled";
    private const string BracketedPlaceholder = "[untitled]";

    /// <summary>
    /// Whether the text is only an "Untitled" placeholder, optionally followed by
    /// bracketed version text. "Untitled 1" and "Untitled Love" are real titles.
    /// </summary>
    public static bool IsPlaceholder(string title)
    {
        ArgumentNullException.ThrowIfNull(title);

        string text = title.Trim();
        if (text.StartsWith(BracketedPlaceholder, StringComparison.OrdinalIgnoreCase))
        {
            text = Placeholder + text[BracketedPlaceholder.Length..];
        }

        return text[..VersionStart(text)].Trim().Equals(Placeholder, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// The trailing bracketed version text of a track without a title, such as
    /// "(Siriusmo Remix)", or an empty string.
    /// </summary>
    public static string VersionText(string title)
    {
        ArgumentNullException.ThrowIfNull(title);

        string text = title.Trim();
        int start = VersionStart(text);
        if (text.StartsWith(BracketedPlaceholder, StringComparison.OrdinalIgnoreCase) && start < BracketedPlaceholder.Length)
        {
            start = BracketedPlaceholder.Length;
        }

        return start == 0 ? string.Empty : text[start..].Trim();
    }

    private static int VersionStart(string text)
    {
        int start = text.Length;
        int end = text.Length;
        while (end > 0 && GroupStart(text, end) is { } groupStart)
        {
            start = groupStart;
            end = groupStart;
            while (end > 0 && char.IsWhiteSpace(text[end - 1]))
            {
                end--;
            }
        }

        return start;
    }

    private static int? GroupStart(string text, int end)
    {
        char close = text[end - 1];
        if (close is not (')' or ']'))
        {
            return null;
        }

        char open = close == ')' ? '(' : '[';
        int depth = 0;
        for (int index = end - 1; index >= 0; index--)
        {
            if (text[index] == close)
            {
                depth++;
            }
            else if (text[index] == open && --depth == 0)
            {
                return index;
            }
        }

        return null;
    }
}
