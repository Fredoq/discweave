using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.ReviewWorkbench;

public static partial class ReviewWorkbenchSignalBuilder
{
    private const string ReleaseIdProperty = "_releaseId";
    private const string StatusProperty = "_status";
    private const string MediumTypeProperty = "_mediumType";
    private const string ConditionProperty = "_condition";
    private const string StorageLocationProperty = "_storageLocation";
    private const string ReleaseTargetType = "release";
    private const string MainArtistRole = "mainArtist";
    private const string RemixerRole = "remixer";

    public static async Task<IReadOnlyList<ReviewWorkbenchSignal>> BuildAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        CancellationToken cancellationToken)
    {
        Release[] releases = await context.Releases.AsNoTracking()
            .Where(release => release.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        Track[] tracks = await context.Tracks.AsNoTracking()
            .Where(track => track.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        OwnedItemProjection[] ownedItems = await context.OwnedItems.AsNoTracking()
            .Where(item => item.CollectionId == collectionId)
            .Select(item => new OwnedItemProjection(
                item.Id,
                EF.Property<ReleaseId>(item, ReleaseIdProperty),
                EF.Property<OwnershipStatus>(item, StatusProperty),
                EF.Property<string>(item, MediumTypeProperty),
                EF.Property<ItemCondition?>(item, ConditionProperty),
                EF.Property<string?>(item, StorageLocationProperty)))
            .ToArrayAsync(cancellationToken);
        ReleaseTrack[] releaseTracks = await context.ReleaseTracks.AsNoTracking()
            .Where(track => track.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        LocalAudioFile[] localAudioFiles = await context.LocalAudioFiles.AsNoTracking()
            .Where(file => file.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        DigitalTrackFileLink[] digitalTrackFileLinks = await context.DigitalTrackFileLinks.AsNoTracking()
            .Where(link => link.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);

        Credit[] credits = await context.Credits.AsNoTracking()
            .Where(credit => credit.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        ILookup<Guid, Guid> mainArtists = CreditedArtists(credits, MainArtistRole);
        var artistIdentities = mainArtists.ToDictionary(artists => artists.Key, ArtistIdentity);

        Dictionary<LabelId, string> labelNames = await context.Labels.AsNoTracking()
            .Where(label => label.CollectionId == collectionId)
            .ToDictionaryAsync(label => label.Id, label => label.Name, cancellationToken);

        var releaseTitles = releases
            .DistinctBy(release => release.Id.Value)
            .ToDictionary(release => release.Id.Value, release => release.Summary.Title);
        var trackTitles = tracks
            .DistinctBy(track => track.Id.Value)
            .ToDictionary(track => track.Id.Value, track => track.Title);
        TrackStackContext stacks = await LoadTrackStackContextAsync(
            context, collectionId, tracks, credits, mainArtists, cancellationToken);
        List<ReviewWorkbenchSignal> signals = [];

        signals.AddRange(DuplicateReleaseSignals(collectionId, releases, artistIdentities, labelNames));
        signals.AddRange(DuplicateTrackSignals(
            collectionId,
            tracks.Where(track => artistIdentities.ContainsKey(track.Id.Value)),
            artistIdentities,
            stacks));
        signals.AddRange(DuplicateLocalAudioFileSignals(collectionId, localAudioFiles));
        signals.AddRange(MissingMetadataSignals(collectionId, releases, tracks, ownedItems, releaseTitles, trackTitles));
        signals.AddRange(DigitalFileCoverageSignals(
            collectionId,
            ownedItems,
            releaseTracks,
            localAudioFiles,
            digitalTrackFileLinks,
            releaseTitles,
            trackTitles));
        signals.AddRange(FormatGapSignals(
            collectionId,
            ownedItems,
            releaseTracks,
            localAudioFiles,
            digitalTrackFileLinks,
            releaseTitles,
            trackTitles));
        signals.AddRange(await RelationGapSignalsAsync(
            context,
            collectionId,
            tracks,
            stacks,
            new RelationFileEvidence(releaseTracks, localAudioFiles, digitalTrackFileLinks),
            cancellationToken));
        signals.AddRange(await ImportCleanupSignalsAsync(
            context, collectionId, releaseTitles, trackTitles,
            releases.Where(release => release.Summary.Metadata.ReleaseDate.HasValue)
                .Select(release => release.Id).ToHashSet(),
            cancellationToken));

        return [.. signals.OrderBy(signal => signal.Category, StringComparer.Ordinal)
            .ThenBy(signal => signal.Subtype, StringComparer.Ordinal)
            .ThenBy(signal => signal.Title, StringComparer.OrdinalIgnoreCase)
            .ThenBy(signal => signal.StableKey, StringComparer.Ordinal)];
    }

    private static ILookup<Guid, Guid> CreditedArtists(IEnumerable<Credit> credits, string role)
    {
        return credits
            .Where(credit => credit.Roles.Contains(role))
            .ToLookup(
                credit => credit.Target switch
                {
                    ReleaseCreditTarget release => release.ReleaseId.Value,
                    TrackCreditTarget track => track.TrackId.Value,
                    _ => Guid.Empty
                },
                credit => credit.Contributor.ArtistId.Value);
    }

    private static string ArtistIdentity(IEnumerable<Guid> artistIds)
    {
        return string.Join("|", artistIds.Distinct().Order());
    }

    private static IEnumerable<ReviewWorkbenchSignal> MissingMetadataSignals(
        CollectionId collectionId,
        IEnumerable<Release> releases,
        IEnumerable<Track> tracks,
        IEnumerable<OwnedItemProjection> ownedItems,
        IReadOnlyDictionary<Guid, string> releaseTitles,
        IReadOnlyDictionary<Guid, string> trackTitles)
    {
        foreach (Release release in releases.Where(release => !release.Summary.Metadata.Year.HasValue && !release.Summary.Metadata.ReleaseDate.HasValue))
        {
            yield return SingleTargetSignal(
                collectionId,
                ReviewWorkbenchCategories.MissingMetadata,
                ReviewWorkbenchSubtypes.ReleasesMissingYearOrDate,
                $"Release missing year or date: {release.Summary.Title}",
                Target(ReviewWorkbenchTargetKinds.Release, release.Id.Value, release.Summary.Title)) with
            { ReleaseDateReviewReleaseId = release.Id.Value };
        }

        foreach (Release release in releases.Where(release => !release.IsNotOnLabel && release.Labels.Count == 0))
        {
            yield return SingleTargetSignal(
                collectionId,
                ReviewWorkbenchCategories.MissingMetadata,
                ReviewWorkbenchSubtypes.ReleasesMissingLabel,
                $"Release missing label: {release.Summary.Title}",
                Target(ReviewWorkbenchTargetKinds.Release, release.Id.Value, release.Summary.Title));
        }

        foreach (Track track in tracks.Where(track => !track.Details.Duration.HasValue))
        {
            yield return SingleTargetSignal(
                collectionId,
                ReviewWorkbenchCategories.MissingMetadata,
                ReviewWorkbenchSubtypes.TracksMissingDuration,
                $"Track missing duration: {track.Title}",
                Target(ReviewWorkbenchTargetKinds.Track, track.Id.Value, track.Title));
        }

        foreach (OwnedItemProjection item in ownedItems.Where(item => item.IsPossessed && item.Condition is null && item.IsPhysical))
        {
            yield return SingleTargetSignal(
                collectionId,
                ReviewWorkbenchCategories.MissingMetadata,
                ReviewWorkbenchSubtypes.OwnedItemsMissingCondition,
                $"Owned item missing condition: {OwnedItemTitle(item, releaseTitles, trackTitles)}",
                OwnedItemTarget(item, releaseTitles, trackTitles));
        }

        foreach (OwnedItemProjection item in ownedItems.Where(item => item.IsPossessed && string.IsNullOrWhiteSpace(item.StorageLocation) && item.IsPhysical))
        {
            yield return SingleTargetSignal(
                collectionId,
                ReviewWorkbenchCategories.MissingMetadata,
                ReviewWorkbenchSubtypes.OwnedItemsMissingStorageLocation,
                $"Owned item missing storage location: {OwnedItemTitle(item, releaseTitles, trackTitles)}",
                OwnedItemTarget(item, releaseTitles, trackTitles));
        }
    }

}
