using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Api.Features.ReviewWorkbench;

public static partial class ReviewWorkbenchSignalBuilder
{
    private static IEnumerable<ReviewWorkbenchSignal> DuplicateTrackSignals(
        CollectionId collectionId,
        IEnumerable<Track> tracks,
        Dictionary<Guid, string> artistIdentities,
        TrackStackContext stacks)
    {
        // Different remixers mean different recordings, so they are never duplicates.
        // Tracks without a title share only the "Untitled" placeholder, which proves nothing.
        return tracks
            .Where(track => !track.HasNoTitle && track.Title.Trim().Length > 0)
            .GroupBy(track => (
                Artist: artistIdentities[track.Id.Value],
                Title: NormalizeGroupKey(track.Title.Trim()),
                Remixers: stacks.RemixerIdentity(track.Id)))
            .SelectMany(group => SplitLinkedTracks([.. group], stacks))
            .Select(group =>
            {
                string displayKey = group.Select(track => track.Title.Trim()).Order(StringComparer.OrdinalIgnoreCase).First();
                Track[] ordered = [.. group.OrderBy(track => track.Id.Value)];

                return CreateSignal(
                    collectionId,
                    ReviewWorkbenchCategories.DuplicateCandidates,
                    ReviewWorkbenchSubtypes.DuplicateTracks,
                    $"Duplicate track title: {displayKey}",
                    [.. ordered.Select(track => Target(ReviewWorkbenchTargetKinds.Track, track.Id.Value, track.Title))],
                    displayKey) with
                { StackReview = stacks.Review(ordered) };
            });
    }

    /// <summary>
    /// Groups the tracks that can still be duplicates of one another. Two directly linked
    /// tracks share a group only through another track that is not linked to one of them.
    /// </summary>
    private static IEnumerable<IReadOnlyList<Track>> SplitLinkedTracks(IReadOnlyList<Track> tracks, TrackStackContext stacks)
    {
        List<Track> remaining = [.. tracks];
        while (remaining.Count > 0)
        {
            List<Track> group = [remaining[0]];
            remaining.RemoveAt(0);
            for (int index = 0; index < group.Count; index++)
            {
                Track current = group[index];
                group.AddRange(remaining.Where(track => !stacks.AreLinked(current.Id, track.Id)));
                _ = remaining.RemoveAll(track => !stacks.AreLinked(current.Id, track.Id));
            }

            if (group.Count > 1)
            {
                yield return group;
            }
        }
    }
}
