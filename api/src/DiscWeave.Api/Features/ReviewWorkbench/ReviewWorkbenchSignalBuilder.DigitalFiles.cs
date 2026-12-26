using DiscWeave.Domain.Catalog;
using DiscWeave.Api.Features.Releases;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;

namespace DiscWeave.Api.Features.ReviewWorkbench;

public static partial class ReviewWorkbenchSignalBuilder
{
    private const string UnmappedFileKeyCategory = "importCleanup";

    private static IEnumerable<ReviewWorkbenchSignal> DuplicateLocalAudioFileSignals(
        CollectionId collectionId,
        IReadOnlyList<LocalAudioFile> localAudioFiles)
    {
        Dictionary<string, List<LocalAudioFile>> filesByHash = new(StringComparer.OrdinalIgnoreCase);
        foreach (LocalAudioFile file in localAudioFiles)
        {
            string? contentHash = OptionalString(file.ContentHash);
            if (string.IsNullOrWhiteSpace(contentHash))
            {
                continue;
            }

            if (!filesByHash.TryGetValue(contentHash, out List<LocalAudioFile>? files))
            {
                files = [];
                filesByHash[contentHash] = files;
            }

            files.Add(file);
        }

        return filesByHash
            .Where(pair => pair.Value.Count > 1)
            .Select(pair =>
            {
                ReviewWorkbenchSignalTarget[] targets =
                [
                    .. pair.Value
                        .Select(LocalAudioFileTarget)
                        .OrderBy(target => target.Title, StringComparer.OrdinalIgnoreCase)
                        .ThenBy(target => target.Id)
                ];

                return CreateSignal(
                    collectionId,
                    ReviewWorkbenchCategories.DuplicateCandidates,
                    ReviewWorkbenchSubtypes.DuplicateDigitalFileIdentities,
                    $"Duplicate local audio file identity: {ShortHash(pair.Key)}",
                    targets,
                    pair.Key);
            });
    }

    private static IEnumerable<ReviewWorkbenchSignal> DigitalFileCoverageSignals(
        CollectionId collectionId,
        IReadOnlyList<OwnedItemProjection> ownedItems,
        IReadOnlyList<ReleaseTrack> releaseTracks,
        IReadOnlyList<LocalAudioFile> localAudioFiles,
        IReadOnlyList<DigitalTrackFileLink> digitalTrackFileLinks,
        IReadOnlyDictionary<Guid, string> releaseTitles,
        IReadOnlyDictionary<Guid, string> trackTitles)
    {
        var releaseTracksByReleaseId = releaseTracks
            .GroupBy(track => track.ReleaseId)
            .ToDictionary(group => group.Key, group => ReleaseTrackOrdering.ByPosition(group).ToArray());
        var linkedReleaseTrackIdsByOwnedItemId = digitalTrackFileLinks
            .GroupBy(link => link.DigitalOwnedItemId)
            .ToDictionary(group => group.Key, group => group.Select(link => link.ReleaseTrackId).ToHashSet());

        foreach (OwnedItemProjection item in ownedItems.Where(item => item.IsPossessed && item.IsDigital))
        {
            ReleaseTrack[] itemReleaseTracks = releaseTracksByReleaseId.GetValueOrDefault(item.ReleaseId) ?? [];
            if (itemReleaseTracks.Length == 0)
            {
                continue;
            }

            HashSet<ReleaseTrackId> linkedReleaseTrackIds = linkedReleaseTrackIdsByOwnedItemId.GetValueOrDefault(item.Id) ?? [];
            ReleaseTrack[] missingTracks = [.. itemReleaseTracks.Where(track => !linkedReleaseTrackIds.Contains(track.Id))];
            if (missingTracks.Length == 0)
            {
                continue;
            }

            string releaseTitle = OwnedItemTitle(item, releaseTitles, trackTitles);
            string comparisonKey = string.Join("|", missingTracks.Select(track => track.Id.Value.ToString("D")).Order(StringComparer.Ordinal));
            yield return CreateSignal(
                collectionId,
                ReviewWorkbenchCategories.MissingMetadata,
                ReviewWorkbenchSubtypes.DigitalCopiesMissingLinkedFiles,
                $"Digital copy missing linked files: {releaseTitle}",
                [OwnedItemTarget(item, releaseTitles, trackTitles)],
                comparisonKey);
        }

        HashSet<LocalAudioFileId> linkedLocalAudioFileIds = [.. digitalTrackFileLinks.Select(link => link.LocalAudioFileId)];
        foreach (LocalAudioFile file in localAudioFiles.Where(file => file.Format is not { HasValue: true }))
        {
            yield return SingleTargetSignal(
                collectionId,
                ReviewWorkbenchCategories.MissingMetadata,
                ReviewWorkbenchSubtypes.LocalAudioFilesMissingFormat,
                $"Local audio file missing format: {file.Path.Value}",
                LocalAudioFileTarget(file));
        }

        foreach (LocalAudioFile file in localAudioFiles.Where(file => file.Codec is not { HasValue: true }))
        {
            yield return SingleTargetSignal(
                collectionId,
                ReviewWorkbenchCategories.MissingMetadata,
                ReviewWorkbenchSubtypes.LocalAudioFilesMissingCodec,
                $"Local audio file missing codec: {file.Path.Value}",
                LocalAudioFileTarget(file));
        }

        foreach (LocalAudioFile file in localAudioFiles.Where(file => !linkedLocalAudioFileIds.Contains(file.Id)))
        {
            ReviewWorkbenchSignalTarget target = LocalAudioFileTarget(file);
            yield return SingleTargetSignal(
                collectionId,
                ReviewWorkbenchCategories.MissingMetadata,
                ReviewWorkbenchSubtypes.LocalAudioFilesUnmapped,
                $"Local audio file is not mapped to a release track: {file.Path.Value}",
                target) with
            {
                // The original category stays in the key so that earlier triage decisions still apply.
                StableKey = ReviewWorkbenchStableKey.Create(
                    collectionId,
                    UnmappedFileKeyCategory,
                    ReviewWorkbenchSubtypes.LocalAudioFilesUnmapped,
                    ReviewWorkbenchSourceDetectors.CatalogQuality,
                    [target],
                    comparisonKey: null)
            };
        }
    }

    private static IEnumerable<ReviewWorkbenchSignal> LossyWithoutLosslessSignals(
        CollectionId collectionId,
        IReadOnlyList<ReleaseTrack> releaseTracks,
        IReadOnlyList<LocalAudioFile> localAudioFiles,
        IReadOnlyList<DigitalTrackFileLink> digitalTrackFileLinks,
        IReadOnlyDictionary<Guid, string> releaseTitles,
        IReadOnlyDictionary<Guid, string> trackTitles)
    {
        var releaseTracksById = releaseTracks.ToDictionary(track => track.Id);
        var localAudioFilesById = localAudioFiles.ToDictionary(file => file.Id);

        foreach (IGrouping<ReleaseTrackId, DigitalTrackFileLink> group in digitalTrackFileLinks.GroupBy(link => link.ReleaseTrackId))
        {
            LocalAudioFile[] files =
            [
                    .. group
                        .Select(link => localAudioFilesById.TryGetValue(link.LocalAudioFileId, out LocalAudioFile? file) ? file : null)
                        .OfType<LocalAudioFile>()
            ];
            if (files.Length == 0 ||
                !files.Any(file => ResolvedQuality(file) == AudioFileQuality.Lossy) ||
                files.Any(file => ResolvedQuality(file) == AudioFileQuality.Lossless) ||
                !releaseTracksById.TryGetValue(group.Key, out ReleaseTrack? releaseTrack))
            {
                continue;
            }

            if (releaseTrack.TrackId is not { } trackId)
            {
                continue;
            }

            string trackTitle = ResolveTargetTitle(ReviewWorkbenchTargetKinds.Track, trackId.Value, releaseTitles, trackTitles);
            string releaseTitle = ResolveTargetTitle(ReviewWorkbenchTargetKinds.Release, releaseTrack.ReleaseId.Value, releaseTitles, trackTitles);
            yield return CreateSignal(
                collectionId,
                ReviewWorkbenchCategories.FormatGaps,
                ReviewWorkbenchSubtypes.LossyWithoutLossless,
                $"Lossy file without lossless copy: {trackTitle}",
                [
                    Target(ReviewWorkbenchTargetKinds.Track, trackId.Value, trackTitle, releaseTitle),
                    Target(ReviewWorkbenchTargetKinds.Release, releaseTrack.ReleaseId.Value, releaseTitle)
                ],
                releaseTrack.Id.Value.ToString("D"));
        }
    }

    private static ReviewWorkbenchSignalTarget LocalAudioFileTarget(LocalAudioFile file)
    {
        return Target(ReviewWorkbenchTargetKinds.LocalAudioFile, file.Id.Value, file.Path.Value, LocalAudioFileSubtitle(file));
    }

    private static string? LocalAudioFileSubtitle(LocalAudioFile file)
    {
        string? format = OptionalAudioFormat(file.Format);
        string? codec = OptionalString(file.Codec);

        return (format, codec) switch
        {
            ({ Length: > 0 }, { Length: > 0 }) => $"{format} / {codec}",
            ({ Length: > 0 }, _) => format,
            (_, { Length: > 0 }) => codec,
            _ => null
        };
    }

    private static string? OptionalString(IOptionalValue<string>? value)
    {
        return value is { HasValue: true } ? value.Match(present => present, () => string.Empty) : null;
    }

    private static string? OptionalAudioFormat(IOptionalValue<AudioFileFormat>? value)
    {
        return value is { HasValue: true } ? value.Match(ToAudioFileFormatCode, () => string.Empty) : null;
    }

    private static string ToAudioFileFormatCode(AudioFileFormat format)
    {
        return format switch
        {
            AudioFileFormat.Flac => "flac",
            AudioFileFormat.Mp3 => "mp3",
            AudioFileFormat.Ogg => "ogg",
            AudioFileFormat.Wav => "wav",
            AudioFileFormat.Aiff => "aiff",
            AudioFileFormat.Alac => "alac",
            AudioFileFormat.M4a => "m4a",
            _ => throw new InvalidOperationException("Audio file format is not supported")
        };
    }

    private static AudioFileQuality? ResolvedQuality(LocalAudioFile file)
    {
        return file.Quality is PresentOptionalValue<AudioFileQuality> quality
            ? quality.Value
            : InferredQuality(file);
    }

    private static AudioFileQuality? InferredQuality(LocalAudioFile file)
    {
        AudioFileQuality? codecQuality = OptionalString(file.Codec)?.Trim().ToLowerInvariant() switch
        {
            "alac" or "flac" or "pcm" => AudioFileQuality.Lossless,
            "aac" or "mp3" or "vorbis" or "opus" => AudioFileQuality.Lossy,
            _ => null
        };
        return codecQuality ?? (file.Format is PresentOptionalValue<AudioFileFormat> format
            ? InferredQuality(format.Value)
            : null);
    }

    private static AudioFileQuality? InferredQuality(AudioFileFormat format)
    {
        return format switch
        {
            AudioFileFormat.Flac or AudioFileFormat.Wav or AudioFileFormat.Aiff or AudioFileFormat.Alac => AudioFileQuality.Lossless,
            AudioFileFormat.Mp3 or AudioFileFormat.Ogg => AudioFileQuality.Lossy,
            AudioFileFormat.M4a => null,
            _ => null
        };
    }

    private static string ShortHash(string contentHash)
    {
        string trimmed = contentHash.Trim();
        return trimmed.Length <= 12 ? trimmed : trimmed[..12];
    }
}
