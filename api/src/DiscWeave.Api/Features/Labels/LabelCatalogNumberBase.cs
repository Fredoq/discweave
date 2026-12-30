namespace DiscWeave.Api.Features.Labels;

/// <summary>
/// The part of a catalog number that editions of one release usually share: 50WEAPONS#008 and 50WEAPONS008DGTL both have 50WEAPONS and 8.
/// An equal base is a reason to compare two releases, not a proof that they are the same.
/// </summary>
public sealed record LabelCatalogNumberBase
{
    private LabelCatalogNumberBase(string prefix, string number)
    {
        Prefix = prefix;
        Number = number;
    }

    public string Prefix { get; }

    public string Number { get; }

    /// <summary>
    /// Splits the number after the longest of the label's own prefixes that a digit follows, or after its leading brand when none fits.
    /// Returns null when more digits come after the number, because their meaning is unknown.
    /// </summary>
    public static LabelCatalogNumberBase? Find(string catalogNumber, IReadOnlyList<string> prefixes)
    {
        ArgumentNullException.ThrowIfNull(prefixes);

        string key = LabelDiscogsCatalogMatcher.CatalogKey(catalogNumber);
        string? prefix = prefixes.Select(LabelDiscogsCatalogMatcher.CatalogKey)
            .Where(value => value.Length > 0 && value.Length < key.Length && key.StartsWith(value, StringComparison.Ordinal) && char.IsDigit(key[value.Length]))
            .MaxBy(value => value.Length) ?? LeadingBrand(key);
        if (prefix is null)
        {
            return null;
        }

        string rest = key[prefix.Length..];
        string number = string.Concat(rest.TakeWhile(char.IsDigit));
        return rest[number.Length..].Any(char.IsDigit) ? null : new LabelCatalogNumberBase(prefix, number.TrimStart('0'));
    }

    // Leading digits belong to brands such as 50WEAPONS, so the number starts at the first digit after a letter.
    private static string? LeadingBrand(string key)
    {
        int start = Enumerable.Range(0, key.Length).Skip(1).FirstOrDefault(index => char.IsDigit(key[index]) && char.IsLetter(key[index - 1]));
        return start > 0 ? key[..start] : null;
    }
}
