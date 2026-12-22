namespace DiscWeave.Domain.Imports;

public sealed partial class ReleaseImportDraftTrack
{
    private static List<ReleaseImportArtistCredit> NormalizeArtistCredits(
        IReadOnlyList<ReleaseImportArtistCredit>? artistCredits,
        IReadOnlyList<string> artistNames,
        IReadOnlyList<Guid> selectedArtistIds)
    {
        if (artistCredits is { Count: > 0 })
        {
            return
            [
                .. artistCredits
                    .Select(credit => new ReleaseImportArtistCredit(
                        credit.ArtistId,
                        TrimOrNull(credit.Name) ?? string.Empty,
                        TrimOrNull(credit.Role) ?? string.Empty,
                        NormalizeArtistCreditExternalSource(credit.ExternalSource)))
                    .Where(credit =>
                        credit.ArtistId is not null ||
                        !string.IsNullOrWhiteSpace(credit.Name) ||
                        credit.ExternalSource is not null)
            ];
        }

        List<ReleaseImportArtistCredit> credits = [];
        for (int index = 0; index < artistNames.Count; index++)
        {
            string? name = TrimOrNull(artistNames[index]);
            Guid? artistId = index < selectedArtistIds.Count ? selectedArtistIds[index] : null;
            if (artistId is null && string.IsNullOrWhiteSpace(name))
            {
                continue;
            }

            credits.Add(new ReleaseImportArtistCredit(artistId, name ?? string.Empty, "mainArtist", null));
        }

        return credits;
    }

    private static ReleaseImportArtistCreditExternalSource? NormalizeArtistCreditExternalSource(
        ReleaseImportArtistCreditExternalSource? source)
    {
        return ReleaseImportArtistCreditExternalSourceNormalizer.Normalize(source);
    }
}
