using DiscWeave.Api.Features.ExternalMetadata;
using DiscWeave.Application.ExternalMetadata;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.Settings;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// Prefills an editable import draft from a Discogs release, the way applying a
/// Discogs release to a folder import does.
/// </summary>
internal sealed class RecommendedReleaseDraftFields
{
    private const string MainArtistRole = "mainArtist";

    private readonly ExternalMetadataReleaseDraftResponse _release;
    private readonly CollectionDictionaryEntry[] _dictionary;
    private readonly ILookup<string, Artist> _artistsByName;
    private readonly bool _isVariousArtists;

    private RecommendedReleaseDraftFields(
        ExternalMetadataReleaseDraftResponse release,
        CollectionDictionaryEntry[] dictionary,
        ILookup<string, Artist> artistsByName)
    {
        _release = release;
        _dictionary = dictionary;
        _artistsByName = artistsByName;
        _isVariousArtists = HasOtherTrackArtists(release);
    }

    public static async Task<RecommendedReleaseDraftFields> LoadAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ExternalMetadataReleaseDetail detail,
        CancellationToken cancellationToken)
    {
        ExternalMetadataReleaseDraftResponse release =
            ExternalMetadataReleaseEndpointRouteBuilderExtensions.ToDraftResponse(detail);
        CollectionDictionaryEntry[] dictionary = await context.CollectionDictionaryEntries.AsNoTracking()
            .Where(entry => entry.CollectionId == collectionId &&
                (entry.Kind == DictionaryKind.CreditRole || entry.Kind == DictionaryKind.ReleaseType))
            .ToArrayAsync(cancellationToken);
        string[] names =
        [
            .. release.ArtistCredits.Concat(release.Tracklist.SelectMany(track => track.ArtistCredits))
                .Select(credit => credit.Name.Trim())
                .Distinct(StringComparer.Ordinal)
        ];
        Artist[] artists = await context.Artists.AsNoTracking()
            .Include("_externalSources")
            .Where(artist => artist.CollectionId == collectionId && names.Contains(artist.Name))
            .ToArrayAsync(cancellationToken);

        return new RecommendedReleaseDraftFields(
            release, dictionary, artists.ToLookup(artist => artist.Name, StringComparer.Ordinal));
    }

    public ReleaseImportDraftEditableFields ToDraftFields(ExternalMetadataReleaseDetail detail)
    {
        ReleaseImportArtistCredit[] credits = _isVariousArtists ? [] : [.. _release.ArtistCredits.SelectMany(ToCredits)];
        ReleaseImportLabel[] labels =
        [
            .. _release.Labels.Select(label => new ReleaseImportLabel(
                null, label.Name, label.CatalogNumber, label.HasNoCatalogNumber, label.DiscogsLabelId))
        ];

        return new ReleaseImportDraftEditableFields(
            _release.Title,
            string.IsNullOrWhiteSpace(_release.Type) ? "unknown" : DictionaryCode(DictionaryKind.ReleaseType, _release.Type),
            ToOptional(labels.FirstOrDefault()?.CatalogNumber),
            ToOptional(labels.FirstOrDefault()?.Name),
            detail.ReleaseDate is { } date ? Optional.From(date) : Optional.Missing<DateOnly>(),
            _release.Year is { } year ? Optional.From(year) : Optional.Missing<int>(),
            _isVariousArtists,
            labels.Length == 0,
            Optional.Missing<string>(),
            [.. credits.Select(credit => credit.Name)],
            credits,
            labels,
            [.. credits.Select(credit => credit.ArtistId).OfType<Guid>()],
            _release.Genres ?? [],
            [],
            true,
            []);
    }

    public DraftTrackEditableFields ToTrackFields(ExternalMetadataReleaseTrack source, int index)
    {
        ExternalMetadataReleaseDraftTrackResponse track = _release.Tracklist[index];
        HashSet<string> releaseArtists =
        [
            .. _release.ArtistCredits.Select(credit => Normalize(credit.Name))
        ];
        ReleaseImportArtistCredit[] credits =
        [
            .. track.ArtistCredits.SelectMany(ToCredits)
                .Where(credit => _isVariousArtists || credit.Role != MainArtistRole ||
                    !releaseArtists.Contains(Normalize(credit.Name)))
        ];

        return new DraftTrackEditableFields(
            int.TryParse(source.Position, out int position) && position > 0 ? position : index + 1,
            track.Disc,
            track.Side,
            track.Title,
            source.Duration,
            _release.Year,
            [.. credits.Select(credit => credit.Name)],
            credits,
            !_isVariousArtists,
            [.. credits.Select(credit => credit.ArtistId).OfType<Guid>()],
            ReleaseImportTrackMode.Create,
            null,
            false,
            [],
            HasNoTitle: UntitledTrackTitle.IsPlaceholder(track.Title));
    }

    private IEnumerable<ReleaseImportArtistCredit> ToCredits(ExternalMetadataReleaseDraftArtistCreditResponse credit)
    {
        string name = credit.Name.Trim();
        Guid? artistId = ExistingArtistId(name, credit.ExternalSource);
        // A linked artist keeps its own provenance; the source only identifies new ones.
        ReleaseImportArtistCreditExternalSource? source = artistId is null && credit.ExternalSource is { } external
            ? new ReleaseImportArtistCreditExternalSource(
                external.ProviderName, external.ResourceType, external.ExternalId, external.SourceUrl)
            : null;

        return SplitRoles(credit.Role)
            .Select(role => DictionaryCode(DictionaryKind.CreditRole, role))
            .DefaultIfEmpty(MainArtistRole)
            .Select(role => new ReleaseImportArtistCredit(artistId, name, role, source));
    }

    /// <summary>
    /// The only collection artist of exactly this name, unless it is recorded as
    /// another Discogs artist.
    /// </summary>
    private Guid? ExistingArtistId(string name, ExternalMetadataDraftExternalSourceResponse? source)
    {
        Artist[] matches =
        [
            .. _artistsByName[name].Where(artist => source is null ||
                !artist.ExternalSources.Any(existing => existing.ProviderName == source.ProviderName &&
                    existing.ResourceType == source.ResourceType) ||
                artist.ExternalSources.Any(existing => existing.ProviderName == source.ProviderName &&
                    existing.ResourceType == source.ResourceType && existing.ExternalId == source.ExternalId))
        ];

        return matches.Length == 1 ? matches[0].Id.Value : null;
    }

    private string DictionaryCode(DictionaryKind kind, string value)
    {
        string key = Normalize(value);
        if (kind == DictionaryKind.CreditRole)
        {
            key = key switch
            {
                "remix" or "remixedby" => "remixer",
                "writtenby" or "written" => "composer",
                _ => key
            };
        }

        return _dictionary.FirstOrDefault(entry => entry.Kind == kind &&
            (Normalize(entry.Code) == key || Normalize(entry.Name) == key))?.Code ?? value.Trim();
    }

    private static bool HasOtherTrackArtists(ExternalMetadataReleaseDraftResponse release)
    {
        HashSet<string> releaseArtists = [.. release.ArtistCredits.Select(credit => Normalize(credit.Name))];
        return release.Tracklist.Any(track =>
        {
            HashSet<string> trackArtists =
            [
                .. track.ArtistCredits.Where(credit => credit.Role == MainArtistRole).Select(credit => Normalize(credit.Name))
            ];
            return trackArtists.Count > 0 && !trackArtists.SetEquals(releaseArtists);
        });
    }

    /// <summary>Splits "Remix, Producer [Additional, Vocals]" on commas outside brackets.</summary>
    private static List<string> SplitRoles(string roles)
    {
        List<string> parts = [];
        int depth = 0;
        int start = 0;
        for (int index = 0; index <= roles.Length; index++)
        {
            char character = index == roles.Length ? ',' : roles[index];
            if (character is '[' or '(')
            {
                depth++;
            }
            else if (character is ']' or ')' && depth > 0)
            {
                depth--;
            }

            if (index == roles.Length || (character == ',' && depth == 0))
            {
                string part = roles[start..index].Trim();
                if (part.Length > 0)
                {
                    parts.Add(part);
                }

                start = index + 1;
            }
        }

        return parts;
    }

    // Letters of every alphabet count, so two Cyrillic names never look equal.
    private static string Normalize(string value)
    {
        return new string([.. value.Where(char.IsLetterOrDigit)]).ToLowerInvariant();
    }

    private static IOptionalValue<string> ToOptional(string? value)
    {
        return string.IsNullOrWhiteSpace(value) ? Optional.Missing<string>() : Optional.From(value);
    }
}
