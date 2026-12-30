namespace DiscWeave.Api.Features.Labels;

/// <summary>What the collector already told the catalog about a label.</summary>
public sealed record LabelMatchHints
{
    public LabelMatchHints(IReadOnlyList<string> prefixes, IReadOnlySet<ConfirmedDiscogsMatch> confirmed)
    {
        Prefixes = prefixes;
        Confirmed = confirmed;
    }

    public IReadOnlyList<string> Prefixes { get; }

    public IReadOnlySet<ConfirmedDiscogsMatch> Confirmed { get; }

    public static LabelMatchHints None => new([], new HashSet<ConfirmedDiscogsMatch>());
}
