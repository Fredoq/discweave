using System.Text;
using DiscWeave.Application.ExternalMetadata;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Labels;

public static class LabelDiscogsCatalogMatcher
{
    private static readonly string[] ArtistJoinWords =
        ["AND", "VS", "VERSUS", "FEAT", "FT", "FEATURING", "WITH", "X", "MEETS", "PRES", "PRESENTS"];

    public static async Task<LabelDiscogsCatalogItemResponse[]> MatchAsync(
        DiscWeaveDbContext context, CollectionId collectionId, LabelId labelId,
        IReadOnlyList<DiscogsLabelCatalogItem> items, LabelMatchHints hints, CancellationToken cancellationToken)
    {
        Release[] releases = await context.Releases.AsNoTracking().Include("_externalSources").Include(release => release.Labels)
            .Where(release => release.CollectionId == collectionId).ToArrayAsync(cancellationToken);
        Credit[] credits = await context.Credits.AsNoTracking().Where(credit => credit.CollectionId == collectionId).ToArrayAsync(cancellationToken);
        OwnedItem[] holdings = await context.OwnedItems.AsNoTracking().Where(item => item.CollectionId == collectionId).ToArrayAsync(cancellationToken);
        return Match(labelId, items, releases, credits, holdings, hints);
    }

    public static LabelDiscogsCatalogItemResponse[] Match(LabelId labelId, IReadOnlyList<DiscogsLabelCatalogItem> items,
        IReadOnlyList<Release> releases, IReadOnlyList<Credit> credits, IReadOnlyList<OwnedItem> holdings, LabelMatchHints hints)
    {
        ILookup<ReleaseId, string> artists = credits.Where(credit => credit.Target is ReleaseCreditTarget && credit.Roles.Contains("mainArtist"))
            .ToLookup(credit => ((ReleaseCreditTarget)credit.Target).ReleaseId, credit => credit.Contributor.Name);
        ILookup<ReleaseId, OwnershipStatus> statuses = holdings.ToLookup(item => item.ReleaseId, item => item.Holding.Status);
        return [.. items.Select(item => Map(item, labelId, releases, artists, statuses, hints))];
    }

    private static LabelDiscogsCatalogItemResponse Map(DiscogsLabelCatalogItem item, LabelId labelId, IReadOnlyList<Release> releases,
        ILookup<ReleaseId, string> artists, ILookup<ReleaseId, OwnershipStatus> statuses, LabelMatchHints hints)
    {
        (string kind, Release[] matches) = FindMatches(item, labelId, releases, artists, hints);
        return new LabelDiscogsCatalogItemResponse
        {
            ExternalId = item.ExternalId,
            CatalogNumber = item.CatalogNumber,
            Artist = item.Artist,
            Title = item.Title,
            Year = item.Year,
            Format = item.Format,
            MatchKind = kind,
            Matches = [.. matches.OrderBy(release => release.Id.Value).Select(release => new LabelDiscogsCatalogMatch(
                release.Id.Value, release.Summary.Title, statuses[release.Id].Any(status => status is OwnershipStatus.Owned or OwnershipStatus.NeedsDigitization),
                statuses[release.Id].Contains(OwnershipStatus.Wanted), CatalogNumbers(release, labelId)))]
        };
    }

    private static (string Kind, Release[] Matches) FindMatches(DiscogsLabelCatalogItem item, LabelId labelId,
        IReadOnlyList<Release> releases, ILookup<ReleaseId, string> artists, LabelMatchHints hints)
    {
        Release[] exact = [.. releases.Where(release => release.ExternalSources.Any(source =>
            source.ProviderName == "discogs" && source.ResourceType == "release" && source.ExternalId == item.ExternalId))];
        if (exact.Length > 0)
        {
            return ("exact", exact);
        }

        string catalogKey = CatalogKey(item.CatalogNumber);
        if (catalogKey.Length == 0)
        {
            return ("unmatched", []);
        }

        Release[] similar = [.. releases.Where(release => HasSimilarWording(item, release, artists[release.Id]))];
        Release[] sameNumber = [.. releases.Where(release => CatalogNumbers(release, labelId).Any(value => CatalogKey(value) == catalogKey))];
        Release[] settled = [.. sameNumber.Where(release =>
            similar.Contains(release) || hints.Confirmed.Contains(new ConfirmedDiscogsMatch(item.ExternalId, release.Id.Value)))];
        if (settled.Length > 0)
        {
            return ("catalogNumber", settled);
        }

        Release[] otherNumber = [.. releases.Where(release =>
            HasSameTitle(item, release) && HasSameArtist(item, release, artists[release.Id]) && CanTakeCatalogNumber(release, labelId))];
        if (otherNumber.Length > 0)
        {
            return ("otherNumber", otherNumber);
        }

        // The same number on the same label is worth a look even when neither the title nor the artist is alike.
        Release[] possible = [.. sameNumber.Union(similar.Where(release => HasSameNumberBase(item, release, labelId, hints.Prefixes)))];
        return possible.Length > 0 ? ("possible", possible) : ("unmatched", []);
    }

    private static bool HasSameNumberBase(DiscogsLabelCatalogItem item, Release release, LabelId labelId, IReadOnlyList<string> prefixes)
    {
        return LabelCatalogNumberBase.Find(item.CatalogNumber, prefixes) is { } numberBase && CanTakeCatalogNumber(release, labelId) &&
            CatalogNumbers(release, labelId).Any(value => LabelCatalogNumberBase.Find(value, prefixes) == numberBase);
    }

    // The artist shown for a various artists release says nothing about who is on it, so only its title can be compared.
    private static bool HasSimilarWording(DiscogsLabelCatalogItem item, Release release, IEnumerable<string> artists)
    {
        return HasSameTitle(item, release) || ReleaseWording.HasSimilarTitle(item.Title, release.Summary.Title) || (!release.IsVariousArtists &&
            (HasSameArtist(item, release, artists) || artists.Any(artist => ReleaseWording.HasSimilarArtist(item.Artist, artist))));
    }

    private static bool HasSameTitle(DiscogsLabelCatalogItem item, Release release)
    {
        string title = Normalize(item.Title);
        return title.Length > 0 && Normalize(item.Artist).Length > 0 && Normalize(release.Summary.Title) == title;
    }

    private static bool HasSameArtist(DiscogsLabelCatalogItem item, Release release, IEnumerable<string> artists)
    {
        if (release.IsVariousArtists)
        {
            return Normalize(item.Artist) == "VARIOUS";
        }

        string credit = Normalize(DiscogsArtistNameCleaner.CleanAll(item.Artist));
        string[] names = [.. artists.Select(artist => Normalize(DiscogsArtistNameCleaner.Clean(artist))).Where(name => name.Length > 0).Distinct()];
        return names.Contains(credit) || IsJoinedCredit(credit, names);
    }

    // Discogs joins the artists of a split into one credit, such as "A / B" or "A & B". Every recorded artist must be in it, in any order.
    private static bool IsJoinedCredit(string credit, string[] names)
    {
        return names.Any(name => credit.StartsWith(name, StringComparison.Ordinal) &&
            IsJoinedRemainder(credit[name.Length..], [.. names.Where(other => other != name)]));
    }

    private static bool IsJoinedRemainder(string remainder, string[] names)
    {
        return names.Length == 0 ? remainder.Length == 0 : IsJoinedCredit(remainder, names) || ArtistJoinWords.Any(word =>
            remainder.StartsWith(word, StringComparison.Ordinal) && IsJoinedCredit(remainder[word.Length..], names));
    }

    // A label entry explicitly marked as having no catalog number is the collector's own statement, not a gap to fill.
    private static bool CanTakeCatalogNumber(Release release, LabelId labelId)
    {
        ReleaseLabel[] labels = [.. release.Labels.Where(label => label.LabelId == labelId)];
        return labels.Length > 0 && !Array.Exists(labels, label => label.HasNoCatalogNumber);
    }

    public static string[] CatalogNumbers(Release release, LabelId labelId)
    {
        ArgumentNullException.ThrowIfNull(release);

        return [.. release.Labels.Where(label => label.LabelId == labelId && label.CatalogNumber is { HasValue: true })
            .Select(label => label.CatalogNumber.Match(static value => value, static () => string.Empty))];
    }

    public static string CatalogKey(string value)
    {
        string key = Normalize(value);
        return key == "NONE" ? string.Empty : key;
    }

    private static string Normalize(string value)
    {
        return string.Concat(value.Normalize(NormalizationForm.FormKC).Where(char.IsLetterOrDigit)).ToUpperInvariant();
    }
}
