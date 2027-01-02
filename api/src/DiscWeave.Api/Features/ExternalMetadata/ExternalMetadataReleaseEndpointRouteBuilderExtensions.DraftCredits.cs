using System.Globalization;

using DiscWeave.Application.ExternalMetadata;

namespace DiscWeave.Api.Features.ExternalMetadata;

public static partial class ExternalMetadataReleaseEndpointRouteBuilderExtensions
{
    private static ExternalMetadataReleaseDraftArtistCreditResponse ToDraftArtistCredit(
        ExternalMetadataArtistReference artist,
        string role)
    {
        return new ExternalMetadataReleaseDraftArtistCreditResponse(
            artist.Name,
            role,
            ToDraftSourceResponse(artist.Source));
    }

    private static ExternalMetadataReleaseDraftArtistCreditResponse ToDraftArtistCredit(
        ExternalMetadataReleaseCredit credit)
    {
        return new ExternalMetadataReleaseDraftArtistCreditResponse(
            credit.Name,
            credit.Role,
            ToDraftSourceResponse(credit.Source));
    }

    private static ExternalMetadataDraftExternalSourceResponse? ToDraftSourceResponse(ExternalMetadataSource? source)
    {
        return source is null
            ? null
            : new ExternalMetadataDraftExternalSourceResponse(
                source.ProviderName,
                source.ResourceType,
                source.ExternalId,
                source.SourceUrl);
    }

    private static ExternalMetadataReleaseDraftProviderReferenceResponse ToReleaseDraftProviderReference(
        ExternalMetadataSource source)
    {
        return new ExternalMetadataReleaseDraftProviderReferenceResponse(
            source.ProviderName.Trim().ToLowerInvariant(),
            source.ResourceType.Trim().ToLowerInvariant(),
            source.ExternalId,
            source.SourceUrl);
    }

    internal static ExternalMetadataReleaseDraftResponse ToDraftResponse(ExternalMetadataReleaseDetail detail)
    {
        var remixers = new ReleaseRemixerPlacement(detail);
        IReadOnlyList<ExternalMetadataArtistReference> mainArtists = DraftArtistReferences(detail);
        // Without a main artist, the tracks would inherit the remixer as theirs.
        IReadOnlyList<ExternalMetadataReleaseCredit> releaseRemixers = mainArtists.Count > 0 ? remixers.ForRelease : [];
        return new ExternalMetadataReleaseDraftResponse(
            detail.Title,
            detail.Type,
            detail.Genres,
            detail.Year ?? detail.ReleaseDate?.Year,
            detail.ReleaseDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            [.. mainArtists.Select(artist => ToDraftArtistCredit(artist, "mainArtist")),
                .. releaseRemixers.Select(ToDraftArtistCredit)],
            DraftLabels(detail),
            [.. detail.Tracklist.Select((track, index) => ToDraftTrackResponse(detail, track, index, remixers))],
            [.. detail.RelatedSources
                .Append(detail.Source)
                .DistinctBy(source => new
                {
                    ProviderCode = source.ProviderName.Trim().ToLowerInvariant(),
                    ResourceType = source.ResourceType.Trim().ToLowerInvariant(),
                    source.ExternalId
                })
                .Select(ToReleaseDraftProviderReference)]);
    }

    private static IReadOnlyList<ExternalMetadataReleaseDraftLabelResponse> DraftLabels(ExternalMetadataReleaseDetail detail)
    {
        return detail.LabelDetails.Count > 0
            ? [.. detail.LabelDetails.Select(label => new ExternalMetadataReleaseDraftLabelResponse(
                label.Name,
                label.CatalogNumber,
                string.IsNullOrWhiteSpace(label.CatalogNumber),
                label.ExternalId))]
            : [.. detail.Labels.Select((label, index) => new ExternalMetadataReleaseDraftLabelResponse(
                label,
                index == 0 ? detail.CatalogNumber : null,
                index != 0 || string.IsNullOrWhiteSpace(detail.CatalogNumber)))];
    }

    private static ExternalMetadataReleaseDraftTrackResponse ToDraftTrackResponse(
        ExternalMetadataReleaseDetail detail,
        ExternalMetadataReleaseTrack track,
        int index,
        ReleaseRemixerPlacement remixers)
    {
        return new ExternalMetadataReleaseDraftTrackResponse(
            track.Title,
            index + 1,
            track.Disc,
            track.Side,
            ToDurationSeconds(track.Duration),
            DraftTrackCredits(detail, track, remixers.ForTrack(index)),
            [.. track.ExternalSources.Select(ToReleaseDraftProviderReference)]);
    }

    private static ExternalMetadataReleaseDraftArtistCreditResponse[] DraftTrackCredits(
        ExternalMetadataReleaseDetail detail,
        ExternalMetadataReleaseTrack track,
        IEnumerable<ExternalMetadataReleaseCredit> releaseRemixers)
    {
        IEnumerable<ExternalMetadataReleaseDraftArtistCreditResponse> mainArtists = DraftArtistReferences(track)
            .Where(artist => !string.IsNullOrWhiteSpace(artist.Name))
            .Select(artist => ToDraftArtistCredit(artist, "mainArtist"));
        IEnumerable<ExternalMetadataReleaseDraftArtistCreditResponse> trackCredits = detail.Credits
            .Where(credit => ReleaseRemixerPlacement.TrackCreditMatches(credit, track))
            .Concat(releaseRemixers)
            .Where(credit => !string.IsNullOrWhiteSpace(credit.Name))
            .Select(ToDraftArtistCredit);

        return [.. mainArtists.Concat(trackCredits)];
    }

    private static IReadOnlyList<ExternalMetadataArtistReference> DraftArtistReferences(ExternalMetadataReleaseDetail detail)
    {
        return detail.ArtistReferences is { Count: > 0 }
            ? detail.ArtistReferences
            : [.. detail.Artists.Select(artist => new ExternalMetadataArtistReference(artist, null))];
    }

    private static IReadOnlyList<ExternalMetadataArtistReference> DraftArtistReferences(ExternalMetadataReleaseTrack track)
    {
        return track.ArtistReferences is { Count: > 0 }
            ? track.ArtistReferences
            : [.. track.Artists.Select(artist => new ExternalMetadataArtistReference(artist, null))];
    }
}
