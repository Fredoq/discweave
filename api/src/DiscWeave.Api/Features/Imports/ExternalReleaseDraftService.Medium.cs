using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Optional;

namespace DiscWeave.Api.Features.Imports;

public sealed partial class ExternalReleaseDraftService
{
    /// <summary>Leaves the medium open when the release combines different media, such as CD and vinyl.</summary>
    private static ReleaseImportCollectionItemIntent.NewWanted InferUnambiguousWantedIntent(
        IReadOnlyList<string> formats)
    {
        ReleaseImportCollectionItemIntent.NewWanted[] intents =
        [
            .. formats.Select(format => InferWantedIntent([format])).Where(intent => intent.Medium.HasValue)
        ];
        int mediumTypes = intents
            .Select(intent => intent.Medium)
            .OfType<PresentOptionalValue<ReleaseImportMediumIntent>>()
            .Select(medium => medium.Value.GetType())
            .Distinct()
            .Count();

        return mediumTypes == 1 ? intents[0] : ReleaseImportCollectionItemIntent.NewWanted.WithoutMedium();
    }

    private static ReleaseImportCollectionItemIntent.NewWanted InferWantedIntent(
        IReadOnlyList<string> formats)
    {
        string? format = formats
            .Select(value => value.Trim())
            .FirstOrDefault(value => value.Length > 0);
        if (format is null)
        {
            return ReleaseImportCollectionItemIntent.NewWanted.WithoutMedium();
        }

        ReleaseImportMediumIntent? medium = format switch
        {
            _ when ContainsAny(format, "digital", "file") =>
                ReleaseImportMediumIntent.Digital.Create(),
            _ when ContainsAny(format, "vinyl", "shellac", "lp", "7\"", "10\"", "12\"", "rpm") =>
                ReleaseImportMediumIntent.Vinyl.Create(format),
            _ when ContainsAny(format, "compact disc", "cd") =>
                ReleaseImportMediumIntent.CompactDisc.Create(1),
            _ when ContainsAny(format, "cassette", "tape") =>
                ReleaseImportMediumIntent.Cassette.Create(format),
            _ => null
        };

        return medium is null
            ? ReleaseImportCollectionItemIntent.NewWanted.WithoutMedium()
            : ReleaseImportCollectionItemIntent.NewWanted.WithMedium(medium);
    }

    private static bool ContainsAny(string value, params string[] markers)
    {
        return markers.Any(marker => value.Contains(marker, StringComparison.OrdinalIgnoreCase));
    }
}
