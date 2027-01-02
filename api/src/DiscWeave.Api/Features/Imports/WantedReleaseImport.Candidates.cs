using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

internal static partial class WantedReleaseImport
{
    /// <summary>Loads the releases that share the title or the Discogs release with the import.</summary>
    private static async Task<Release[]> LoadCandidatesAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        string title,
        ReleaseId[] releaseIds,
        HashSet<string> discogsIds,
        CancellationToken cancellationToken)
    {
        string titleKey = TrackMatchTitle.VariantKey(title);
        // Most of the collection is ruled out by title, so tracklists load for the rest only.
        var titles = await context.Releases.AsNoTracking()
            .Where(release => release.CollectionId == collectionId && releaseIds.Contains(release.Id))
            .Select(release => new
            {
                release.Id,
                release.Summary.Title,
                IsSameDiscogsRelease = EF.Property<List<ExternalSourceReference>>(release, "_externalSources").Any(source =>
                    source.ProviderName == "discogs" && source.ResourceType == "release" && discogsIds.Contains(source.ExternalId))
            })
            .ToArrayAsync(cancellationToken);
        ReleaseId[] candidateIds =
        [
            .. titles
                .Where(release => release.IsSameDiscogsRelease || TrackMatchTitle.VariantKey(release.Title) == titleKey)
                .Select(release => release.Id)
        ];
        return await context.Releases.AsNoTracking()
            .Include("_externalSources")
            .Where(release => release.CollectionId == collectionId && candidateIds.Contains(release.Id))
            .ToArrayAsync(cancellationToken);
    }

    private static WantedReleaseMatchResponse ToMatch(
        Release release,
        IEnumerable<CreditContributor> artists,
        OwnedItem[] copies,
        bool isSameRelease,
        int matchedTracks,
        int fileCount)
    {
        return new WantedReleaseMatchResponse(
            release.Id.Value,
            release.Summary.Title,
            release.IsVariousArtists
                ? ["Various Artists"]
                : [.. artists.Select(artist => artist.Name).Distinct(StringComparer.Ordinal)],
            release.Summary.Metadata.Year is PresentOptionalValue<int> year ? year.Value : null,
            [.. copies.Where(IsWanted).Select(MediumCode).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal)],
            isSameRelease,
            matchedTracks,
            fileCount,
            copies.Any(item => item.Holding.Medium.Type == OwnedItemType.Digital));
    }
}
