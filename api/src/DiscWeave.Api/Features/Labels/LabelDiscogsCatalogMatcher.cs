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
    public static async Task<LabelDiscogsCatalogItemResponse[]> MatchAsync(
        DiscWeaveDbContext context, CollectionId collectionId, LabelId labelId,
        IReadOnlyList<DiscogsLabelCatalogItem> items, CancellationToken cancellationToken)
    {
        Release[] releases = await context.Releases.AsNoTracking().Include("_externalSources").Include(release => release.Labels)
            .Where(release => release.CollectionId == collectionId).ToArrayAsync(cancellationToken);
        Credit[] credits = await context.Credits.AsNoTracking().Where(credit => credit.CollectionId == collectionId).ToArrayAsync(cancellationToken);
        OwnedItem[] holdings = await context.OwnedItems.AsNoTracking().Where(item => item.CollectionId == collectionId).ToArrayAsync(cancellationToken);
        return Match(labelId, items, releases, credits, holdings);
    }

    public static LabelDiscogsCatalogItemResponse[] Match(LabelId labelId, IReadOnlyList<DiscogsLabelCatalogItem> items,
        IReadOnlyList<Release> releases, IReadOnlyList<Credit> credits, IReadOnlyList<OwnedItem> holdings)
    {
        ILookup<ReleaseId, string> artists = credits.Where(credit => credit.Target is ReleaseCreditTarget && credit.Roles.Contains("mainArtist"))
            .ToLookup(credit => ((ReleaseCreditTarget)credit.Target).ReleaseId, credit => credit.Contributor.Name);
        ILookup<ReleaseId, OwnershipStatus> statuses = holdings.ToLookup(item => item.ReleaseId, item => item.Holding.Status);
        return [.. items.Select(item => Map(item, labelId, releases, artists, statuses))];
    }

    private static LabelDiscogsCatalogItemResponse Map(DiscogsLabelCatalogItem item, LabelId labelId, IReadOnlyList<Release> releases,
        ILookup<ReleaseId, string> artists, ILookup<ReleaseId, OwnershipStatus> statuses)
    {
        (string kind, Release[] matches) = FindMatches(item, labelId, releases, artists);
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
        IReadOnlyList<Release> releases, ILookup<ReleaseId, string> artists)
    {
        Release[] exact = [.. releases.Where(release => release.ExternalSources.Any(source =>
            source.ProviderName == "discogs" && source.ResourceType == "release" && source.ExternalId == item.ExternalId))];
        if (exact.Length > 0)
        {
            return ("exact", exact);
        }

        string catalogKey = CatalogKey(item.CatalogNumber);
        Release[] sameTitle = catalogKey.Length == 0 ? [] :
            [.. releases.Where(release => HasSameArtistAndTitle(item, release, artists[release.Id]))];
        Release[] sameNumber = [.. sameTitle.Where(release =>
            CatalogNumbers(release, labelId).Any(value => CatalogKey(value) == catalogKey))];
        if (sameNumber.Length > 0)
        {
            return ("catalogNumber", sameNumber);
        }

        Release[] otherNumber = [.. sameTitle.Where(release => CanTakeCatalogNumber(release, labelId))];
        return otherNumber.Length > 0 ? ("otherNumber", otherNumber) : ("unmatched", []);
    }

    private static bool HasSameArtistAndTitle(DiscogsLabelCatalogItem item, Release release, IEnumerable<string> artists)
    {
        return Normalize(item.Title).Length > 0 && Normalize(item.Artist).Length > 0 &&
            Normalize(release.Summary.Title) == Normalize(item.Title) && (release.IsVariousArtists ? Normalize(item.Artist) == "VARIOUS" :
                artists.Any(artist => Normalize(DiscogsArtistNameCleaner.Clean(artist)) == Normalize(DiscogsArtistNameCleaner.Clean(item.Artist))));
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
