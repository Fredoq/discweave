using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// Titles a catalog remix would have if its credited remixer were written in the title,
/// such as "Untitled (Siriusmo Remix)" for "Untitled" with Siriusmo credited as remixer.
/// </summary>
internal sealed class RemixerCreditTitles
{
    private const string RemixerRole = "remixer";
    private const string RemixerRoleJson = "\"remixer\"";

    private readonly ILookup<TrackId, string> _remixers;

    private RemixerCreditTitles(IEnumerable<Credit> credits, ImportMainArtistLookup artists)
    {
        _remixers = credits
            .Where(credit => credit.Roles.Contains(RemixerRole))
            .ToLookup(credit => ((TrackCreditTarget)credit.Target).TrackId, credit => artists.CurrentName(credit.Contributor));
    }

    public static async Task<RemixerCreditTitles> LoadAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ImportMainArtistLookup artists,
        CancellationToken cancellationToken)
    {
        Credit[] credits = await context.Credits.AsNoTracking()
            .Where(credit => credit.CollectionId == collectionId &&
                EF.Property<TrackId?>(credit, "_targetTrackId") != null &&
                EF.Property<string>(credit, "_rolesJson").Contains(RemixerRoleJson))
            .ToArrayAsync(cancellationToken);

        return new RemixerCreditTitles(credits, artists);
    }

    public IEnumerable<string> ForTrack(Track track)
    {
        string[] remixers = [.. _remixers[track.Id].Order(StringComparer.OrdinalIgnoreCase)];
        string[] names = remixers.Length > 1 ? [.. remixers, string.Join(" & ", remixers)] : remixers;
        return names.Select(name => $"{track.Title} ({name} Remix)");
    }
}
