using DiscWeave.Api.Auth;
using DiscWeave.Api.Features.Artists;
using DiscWeave.Api.Features.Credits;
using DiscWeave.Api.Features.ExternalSources;
using DiscWeave.Api.Features.Labels;
using DiscWeave.Api.Features.Releases;
using DiscWeave.Api.Features.Tracks;
using DiscWeave.Application.ExternalSources;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Exports;

public static partial class ExportsEndpointRouteBuilderExtensions
{
    private const int CurrentFormatVersion = 3;
    private const int FivePointRatingFormatVersion = 3;
    private const int MinimumSupportedRestoreFormatVersion = 1;

    public static IEndpointRouteBuilder MapExportsEndpoints(this IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);

        RouteGroupBuilder group = endpoints.MapGroup("/api/exports")
            .WithTags("Exports")
            .RequireAuthorization(DiscWeaveAuthorizationPolicies.CollectionMember);

        _ = group.MapGet("/json", ExportJsonAsync).WithName("ExportCollectionJson");
        _ = group.MapPost("/json/restore", RestoreJsonAsync).WithName("RestoreCollectionJson");
        _ = group.MapGet("/csv", ExportCsvAsync).WithName("ExportCollectionCsv");

        return endpoints;
    }

    private static async Task<IResult> ExportJsonAsync(
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        FollowedLabelsStore followedLabels,
        CancellationToken cancellationToken)
    {
        ExportSnapshotResponse snapshot = await BuildSnapshotAsync(
            context,
            currentCollection.CollectionId,
            includeReviewReport: false,
            cancellationToken);

        try
        {
            IReadOnlySet<LabelId> followedIds = await followedLabels.ReadAsync(currentCollection.CollectionId, cancellationToken);
            return Results.Ok(snapshot with
            {
                FollowedLabels = [.. snapshot.Labels.Where(label => followedIds.Contains(new LabelId(label.Id)))]
            });
        }
        catch (Exception exception) when (FollowedLabelsStore.IsStorageFailure(exception))
        {
            return LabelsEndpointRouteBuilderExtensions.FollowedLabelsUnavailable();
        }
    }

    private static async Task<ExportSnapshotResponse> BuildSnapshotAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        bool includeReviewReport,
        CancellationToken cancellationToken)
    {
        Artist[] artists = await context.Artists.AsNoTracking()
            .Include("_externalSources")
            .Where(artist => artist.CollectionId == collectionId)
            .OrderBy(artist => artist.Name)
            .ToArrayAsync(cancellationToken);
        Label[] labels = await context.Labels.AsNoTracking()
            .Where(label => label.CollectionId == collectionId)
            .OrderBy(label => label.Name)
            .ToArrayAsync(cancellationToken);
        Release[] releases = await context.Releases.AsNoTracking()
            .Include("_externalSources")
            .Include("_genres")
            .Include("_tags")
            .Where(release => release.CollectionId == collectionId)
            .OrderBy(release => release.Summary.Title)
            .ToArrayAsync(cancellationToken);
        Track[] tracks = await context.Tracks.AsNoTracking()
            .Include("_externalSources")
            .Include("_genres")
            .Include("_tags")
            .Where(track => track.CollectionId == collectionId)
            .OrderBy(track => track.Title)
            .ToArrayAsync(cancellationToken);
        Credit[] credits = await context.Credits.AsNoTracking()
            .Where(credit => credit.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        Dictionary<ArtistId, Artist> artistsById = artists.ToDictionary(artist => artist.Id);
        Dictionary<LabelId, Label> labelsById = labels.ToDictionary(label => label.Id);
        Dictionary<TrackId, Track> tracksById = tracks.ToDictionary(track => track.Id);
        var releaseCreditsByReleaseId = credits
            .Where(credit => credit.Target is ReleaseCreditTarget)
            .GroupBy(credit => ((ReleaseCreditTarget)credit.Target).ReleaseId)
            .ToDictionary(group => group.Key, group => group.OrderBy(credit => credit.Id.Value).ToArray());
        var trackCreditsByTrackId = credits
            .Where(credit => credit.Target is TrackCreditTarget)
            .GroupBy(credit => ((TrackCreditTarget)credit.Target).TrackId)
            .ToDictionary(group => group.Key, group => group.OrderBy(credit => credit.Id.Value).ToArray());
        var appearancesByTrackId = releases
            .SelectMany(release => release.Tracklist.Select(releaseTrack => new TrackReleaseAppearance(release, releaseTrack)))
            .Where(appearance => appearance.ReleaseTrack.TrackId.HasValue)
            .Select(appearance => new { TrackId = appearance.ReleaseTrack.TrackId.GetValueOrDefault(), appearance })
            .GroupBy(appearance => appearance.TrackId)
            .ToDictionary(group => group.Key, group => group.Select(item => item.appearance).ToArray());
        Credit[] orderedCredits = [.. credits.OrderBy(credit => credit.Id.Value)];

        return new ExportSnapshotResponse
        {
            FormatVersion = CurrentFormatVersion,
            Artists = [.. artists.Select(ToArtistResponse)],
            Labels = [.. labels.Select(label => new LabelResponse(label.Id.Value, label.Name))],
            Releases = [.. releases.Select(release => ToReleaseResponse(release, releaseCreditsByReleaseId, trackCreditsByTrackId, artistsById, labelsById, tracksById))],
            Tracks = [.. tracks.Select(track => ToTrackResponse(track, trackCreditsByTrackId, appearancesByTrackId, releaseCreditsByReleaseId, artistsById, labelsById))],
            OwnedItems = await LoadOwnedItemsAsync(context, collectionId, cancellationToken),
            LocalAudioFiles = await LoadLocalAudioFilesAsync(context, collectionId, cancellationToken),
            DigitalTrackFileLinks = await LoadDigitalTrackFileLinksAsync(context, collectionId, cancellationToken),
            Playlists = await LoadPlaylistsAsync(context, collectionId, cancellationToken),
            Credits = [.. orderedCredits.Select(credit => CreditMapper.ToResponse(credit))],
            ArtistRelations = await LoadArtistRelationsAsync(context, collectionId, cancellationToken),
            TrackRelations = await LoadTrackRelationsAsync(context, collectionId, cancellationToken),
            Dictionaries = await LoadDictionariesAsync(context, collectionId, cancellationToken),
            ImportPatterns = await LoadImportPatternsAsync(context, collectionId, cancellationToken),
            NamingProfiles = await LoadNamingProfilesAsync(context, collectionId, cancellationToken),
            TagRoleMappings = await LoadTagRoleMappingsAsync(context, collectionId, cancellationToken),
            TrackStackSettings = await LoadTrackStackSettingsAsync(context, collectionId, cancellationToken),
            TrackRelationParserRules = await LoadTrackRelationParserRulesAsync(context, collectionId, cancellationToken),
            ReleaseNamingOverrides = await LoadReleaseNamingOverridesAsync(context, collectionId, cancellationToken),
            RatingCriteria = await LoadRatingCriteriaAsync(context, collectionId, cancellationToken),
            Ratings = await LoadRatingsAsync(context, collectionId, cancellationToken),
            ReviewReportItems = includeReviewReport
                ? await LoadReviewReportItemsAsync(context, collectionId, cancellationToken)
                : []
        };
    }

    private static ArtistResponse ToArtistResponse(Artist artist)
    {
        string type = artist switch
        {
            Person => "person",
            Group => "group",
            _ => throw new InvalidOperationException("Artist type is not supported")
        };

        return new ArtistResponse(
            artist.Id.Value,
            type,
            artist.Name,
            ExternalSourceReferenceMapper.ToResponses(artist.ExternalSources),
            ExternalSourceIdentityHintFormatter.ArtistIdentityHint(artist.ExternalSources));
    }

    private static ReleaseResponse ToReleaseResponse(
        Release release,
        IReadOnlyDictionary<ReleaseId, Credit[]> releaseCreditsByReleaseId,
        IReadOnlyDictionary<TrackId, Credit[]> trackCreditsByTrackId,
        IReadOnlyDictionary<ArtistId, Artist> artistsById,
        Dictionary<LabelId, Label> labelsById,
        Dictionary<TrackId, Track> tracksById)
    {
        ReleaseMetadata metadata = release.Summary.Metadata;
        Credit[] releaseCredits = releaseCreditsByReleaseId.GetValueOrDefault(release.Id) ?? [];
        Guid? primaryLabelId = release.Labels.Count > 0 ? release.Labels[0].LabelId.Value : null;

        return new ReleaseResponse(
            release.Id.Value,
            release.Summary.Title,
            metadata.Type,
            primaryLabelId,
            OptionalInt(metadata.Year),
            OptionalDate(metadata.ReleaseDate),
            [.. release.Cataloging.Genres.Select(genre => genre.Name)],
            [.. release.Cataloging.Tags.Select(tag => tag.Name)],
            release.IsVariousArtists,
            release.IsNotOnLabel,
            ToCoverImageResponse(release),
            ExternalSourceReferenceMapper.ToResponses(release.ExternalSources),
            [.. releaseCredits.Select(credit => ToReleaseArtistCreditResponse(credit, artistsById))],
            [.. release.Labels.Select(label => ToReleaseLabelResponse(label, labelsById))],
            [.. ReleaseTrackOrdering.ByPosition(release.Tracklist).Select(track => ToReleaseTracklistItemResponse(track, trackCreditsByTrackId, artistsById, tracksById))]);
    }

    private static TrackResponse ToTrackResponse(
        Track track,
        IReadOnlyDictionary<TrackId, Credit[]> trackCreditsByTrackId,
        IReadOnlyDictionary<TrackId, TrackReleaseAppearance[]> appearancesByTrackId,
        IReadOnlyDictionary<ReleaseId, Credit[]> releaseCreditsByReleaseId,
        IReadOnlyDictionary<ArtistId, Artist> artistsById,
        Dictionary<LabelId, Label> labelsById)
    {
        Credit[] trackCredits = trackCreditsByTrackId.GetValueOrDefault(track.Id) ?? [];
        TrackReleaseAppearance[] appearances = appearancesByTrackId.GetValueOrDefault(track.Id) ?? [];

        return new TrackResponse(
            track.Id.Value,
            track.Title,
            ToDurationSeconds(track),
            OptionalInt(track.Metadata.VersionYear),
            track.Metadata.IsOriginal,
            [.. track.Cataloging.Genres.Select(genre => genre.Name)],
            [.. track.Cataloging.Tags.Select(tag => tag.Name)],
            ExternalSourceReferenceMapper.ToResponses(track.ExternalSources),
            [.. trackCredits.Select(credit => ToTrackCreditResponse(credit, artistsById))],
            [.. appearances
                .Select(appearance => ToTrackReleaseAppearanceResponse(
                    appearance.Release,
                    appearance.ReleaseTrack,
                    track,
                    releaseCreditsByReleaseId,
                    artistsById,
                    labelsById))
                .OrderBy(appearance => appearance.ReleaseTitle)
                .ThenBy(appearance => appearance.Position)],
            [],
            track.HasNoTitle);
    }

    private static ReleaseArtistCreditResponse ToReleaseArtistCreditResponse(Credit credit, IReadOnlyDictionary<ArtistId, Artist> artistsById)
    {
        ArtistId artistId = credit.Contributor.ArtistId;
        return new ReleaseArtistCreditResponse(
            artistId.Value,
            artistsById.TryGetValue(artistId, out Artist? artist) ? artist.Name : credit.Contributor.Name,
            CreditMapper.ToRoleCode(credit.Role),
            [.. credit.Roles.Select(CreditMapper.ToRoleCode)]);
    }

    private static TrackCreditResponse ToTrackCreditResponse(Credit credit, IReadOnlyDictionary<ArtistId, Artist> artistsById)
    {
        ArtistId artistId = credit.Contributor.ArtistId;
        return new TrackCreditResponse(
            artistId.Value,
            artistsById.TryGetValue(artistId, out Artist? artist) ? artist.Name : credit.Contributor.Name,
            CreditMapper.ToRoleCode(credit.Role),
            [.. credit.Roles.Select(CreditMapper.ToRoleCode)]);
    }

    private static TrackReleaseAppearanceResponse ToTrackReleaseAppearanceResponse(
        Release release,
        ReleaseTrack releaseTrack,
        Track track,
        IReadOnlyDictionary<ReleaseId, Credit[]> releaseCreditsByReleaseId,
        IReadOnlyDictionary<ArtistId, Artist> artistsById,
        Dictionary<LabelId, Label> labelsById)
    {
        Credit[] releaseCredits = releaseCreditsByReleaseId.GetValueOrDefault(release.Id) ?? [];
        ReleaseLabel? releaseLabel = release.Labels.Count > 0 ? release.Labels[0] : null;

        return new TrackReleaseAppearanceResponse(
            release.Id.Value,
            release.Summary.Title,
            release.IsVariousArtists ? "Various Artists" : FormatReleaseArtists(releaseCredits, artistsById),
            OptionalInt(release.Summary.Metadata.Year),
            releaseLabel is null ? null : ToReleaseLabelResponse(releaseLabel, labelsById).Name,
            releaseTrack.Position.Number,
            OptionalString(releaseTrack.Position.Disc),
            OptionalString(releaseTrack.Position.Side),
            ToDurationSeconds(track));
    }

    private sealed record TrackReleaseAppearance(Release Release, ReleaseTrack ReleaseTrack);

    private static string FormatReleaseArtists(IReadOnlyList<Credit> credits, IReadOnlyDictionary<ArtistId, Artist> artistsById)
    {
        string[] artistNames =
        [
            .. credits
                .Where(credit => credit.Roles.Contains("mainArtist", StringComparer.Ordinal))
                .OrderBy(credit => credit.Contributor.ArtistId.Value)
                .Select(credit => artistsById.TryGetValue(credit.Contributor.ArtistId, out Artist? artist) ? artist.Name : credit.Contributor.Name)
        ];

        return artistNames.Length > 0 ? string.Join(", ", artistNames) : "Unknown artist";
    }

    private static ReleaseLabelResponse ToReleaseLabelResponse(ReleaseLabel releaseLabel, Dictionary<LabelId, Label> labelsById)
    {
        return new ReleaseLabelResponse(
            releaseLabel.LabelId.Value,
            labelsById.TryGetValue(releaseLabel.LabelId, out Label? label) ? label.Name : "Unknown label",
            OptionalString(releaseLabel.CatalogNumber),
            releaseLabel.HasNoCatalogNumber);
    }
}
