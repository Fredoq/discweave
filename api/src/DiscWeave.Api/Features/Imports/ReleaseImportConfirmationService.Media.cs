using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public sealed partial class ReleaseImportConfirmationService
{
    private static async Task AddTrackCreditsAsync(
        TrackMaterializationScope scope,
        Track track,
        ReleaseImportDraftTrack draftTrack,
        IReadOnlyDictionary<TrackId, Credit[]> existingCreditsByTrackId,
        CancellationToken cancellationToken)
    {
        IReadOnlyList<ResolvedImportCredit> desiredCredits = await ResolveDraftTrackCreditsAsync(
            scope.Context,
            scope.CollectionId,
            scope.Draft,
            draftTrack,
            scope.ArtistSourceCache,
            cancellationToken);

        AddMissingTrackCredits(scope.Context, scope.CollectionId, track, existingCreditsByTrackId, desiredCredits);
    }

    private static async Task<IReadOnlyList<ResolvedImportCredit>> ResolveDraftTrackCreditsAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportDraft draft,
        ReleaseImportDraftTrack draftTrack,
        ImportArtistSourceResolutionCache artistSourceCache,
        CancellationToken cancellationToken)
    {
        var desiredCredits = new List<ResolvedImportCredit>();
        if (draftTrack.InheritReleaseArtistCredits && !draft.IsVariousArtists)
        {
            foreach (ReleaseImportArtistCredit credit in MainArtistCredits(draft))
            {
                Artist artist = await ResolveArtistCreditAsync(context, collectionId, credit, artistSourceCache, cancellationToken);
                desiredCredits.Add(new ResolvedImportCredit(artist, [MainArtistRole]));
            }
        }

        if (draftTrack.ArtistCredits.Count > 0)
        {
            foreach (ReleaseImportArtistCredit credit in draftTrack.ArtistCredits)
            {
                Artist artist = await ResolveArtistCreditAsync(context, collectionId, credit, artistSourceCache, cancellationToken);
                string role = await ResolveImportCreditRoleAsync(
                    context,
                    collectionId,
                    credit.Role,
                    $"track \"{draftTrack.Title}\" artist \"{artist.Name}\"",
                    cancellationToken);

                desiredCredits.Add(new ResolvedImportCredit(artist, [role]));
            }
        }
        else if (draftTrack.ArtistNames.Count > 0)
        {
            IReadOnlyList<Artist> artists = await ResolveArtistsAsync(context, collectionId, draftTrack.ArtistNames, draftTrack.SelectedArtistIds, cancellationToken);
            foreach (Artist artist in artists)
            {
                desiredCredits.Add(new ResolvedImportCredit(artist, [MainArtistRole]));
            }
        }

        return MergeImportCredits(desiredCredits);
    }

    private static async Task<IReadOnlyDictionary<TrackId, Credit[]>> LoadExistingTrackCreditsAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        IReadOnlyCollection<TrackId> trackIds,
        CancellationToken cancellationToken)
    {
        if (trackIds.Count == 0)
        {
            return new Dictionary<TrackId, Credit[]>();
        }

        TrackId?[] nullableTrackIds = [.. trackIds.Select(trackId => (TrackId?)trackId)];
        Credit[] existingCredits = await context.Credits
            .Where(credit =>
                credit.CollectionId == collectionId &&
                nullableTrackIds.Contains(EF.Property<TrackId?>(credit, "_targetTrackId")))
            .ToArrayAsync(cancellationToken);

        return existingCredits
            .GroupBy(credit => ((TrackCreditTarget)credit.Target).TrackId)
            .ToDictionary(group => group.Key, group => group.ToArray());
    }

    private static void AddMissingTrackCredits(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        Track track,
        IReadOnlyDictionary<TrackId, Credit[]> existingCreditsByTrackId,
        IReadOnlyList<ResolvedImportCredit> desiredCredits)
    {
        Credit[] existingCredits = existingCreditsByTrackId.GetValueOrDefault(track.Id) ?? [];
        var existingRoles = existingCredits
            .SelectMany(credit => credit.Roles.Select(role => new CreditRoleIdentity(credit.Contributor.ArtistId, role)))
            .ToHashSet();

        foreach (ResolvedImportCredit desiredCredit in desiredCredits)
        {
            string[] missingRoles =
            [
                .. desiredCredit.Roles.Where(role => !existingRoles.Contains(new CreditRoleIdentity(desiredCredit.Artist.Id, role)))
            ];
            if (missingRoles.Length == 0)
            {
                continue;
            }

            _ = context.Credits.Add(Credit.Create(
                collectionId,
                CreditId.New(),
                CreditContributor.FromArtist(desiredCredit.Artist),
                CreditTarget.ForTrack(track.Id),
                missingRoles));
            foreach (string role in missingRoles)
            {
                _ = existingRoles.Add(new CreditRoleIdentity(desiredCredit.Artist.Id, role));
            }
        }
    }

    private static IReadOnlyList<ResolvedImportCredit> MergeImportCredits(IReadOnlyList<ResolvedImportCredit> credits)
    {
        return
        [
            .. credits
                .GroupBy(credit => credit.Artist.Id)
                .Select(group => new ResolvedImportCredit(
                    group.First().Artist,
                    [.. group.SelectMany(credit => credit.Roles).Distinct(StringComparer.Ordinal)]))
        ];
    }

    private sealed record ResolvedImportCredit(Artist Artist, IReadOnlyList<string> Roles);

    private sealed record CreditRoleIdentity(ArtistId ArtistId, string Role);
}
