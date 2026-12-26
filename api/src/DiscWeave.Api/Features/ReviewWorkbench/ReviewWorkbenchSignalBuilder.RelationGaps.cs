using DiscWeave.Api.Features.Imports;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Settings;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.ReviewWorkbench;

public static partial class ReviewWorkbenchSignalBuilder
{
    private static async Task<IEnumerable<ReviewWorkbenchSignal>> RelationGapSignalsAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        IReadOnlyList<Track> tracks,
        TrackStackContext stacks,
        RelationFileEvidence fileEvidence,
        CancellationToken cancellationToken)
    {
        string[] activeRelationTypeCodes = await context.CollectionDictionaryEntries.AsNoTracking()
            .Where(entry =>
                entry.CollectionId == collectionId &&
                entry.Kind == DictionaryKind.TrackRelationType &&
                entry.IsActive)
            .Select(entry => entry.Code)
            .ToArrayAsync(cancellationToken);
        HashSet<string> activeRelationTypes = [.. activeRelationTypeCodes];
        if (activeRelationTypes.Count == 0)
        {
            return [];
        }

        TrackRelationParserRule[] rules = await context.TrackRelationParserRules.AsNoTracking()
            .Where(rule =>
                rule.CollectionId == collectionId &&
                rule.IsActive &&
                rule.MatchMode == TrackRelationParserRuleMatchMode.ExactLastParentheticalToken &&
                activeRelationTypes.Contains(rule.RelationTypeCode))
            .ToArrayAsync(cancellationToken);
        HashSet<TrackRelationIdentity> existingRelations =
        [
            .. stacks.Relations.Select(relation => new TrackRelationIdentity(
                relation.SourceTrackId,
                relation.TargetTrackId,
                relation.RelationType))
        ];
        HashSet<TrackRelationIdentity> rejectedRelations = await RejectedRelationIdentitiesAsync(
            context, collectionId, fileEvidence, cancellationToken);
        var tracksByNormalizedTitle = tracks
            .GroupBy(track => RelationSuggestionAnalyzer.NormalizeTitle(track.Title), StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.ToArray(), StringComparer.Ordinal);
        var tracksByConservativeTitle = tracks
            .GroupBy(track => RelationSuggestionAnalyzer.NormalizeTitleConservative(track.Title), StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.ToArray(), StringComparer.Ordinal);
        ILookup<TrackId, ReleaseId> releasesByTrack = fileEvidence.ReleaseTracks
            .Where(row => row.TrackId.HasValue)
            .ToLookup(row => row.TrackId.GetValueOrDefault(), row => row.ReleaseId);
        var signals = new List<ReviewWorkbenchSignal>();

        foreach (Track track in tracks)
        {
            VariantEvidence? evidence = FindVariantEvidence(track, rules, stacks);
            if (evidence is null ||
                (stacks.IsStackType(evidence.RelationTypeCode) && stacks.Graph.IsMember(track.Id)))
            {
                continue;
            }

            Track[] candidateTargets = FindRelationGapTargets(
                track,
                evidence.BaseTitle,
                tracksByNormalizedTitle,
                tracksByConservativeTitle);
            if (candidateTargets.Any(target => HasExpectedRelation(track.Id, target.Id, evidence, existingRelations)))
            {
                continue;
            }

            Track[] originals = OnePerStack(
                candidateTargets
                    .Where(target => IsPossibleOriginal(track, target, evidence, stacks) &&
                        !HasExpectedRelation(track.Id, target.Id, evidence, rejectedRelations) &&
                        !IsRejectedForStack(track, target, evidence, stacks, rejectedRelations))
                    .OrderBy(target => target.Title, StringComparer.OrdinalIgnoreCase)
                    .ThenBy(target => target.Id.Value),
                stacks);
            if (originals.Length == 0)
            {
                continue;
            }

            signals.Add(RelationGapSignal(collectionId, track, evidence, originals, stacks) with
            {
                StackReview = evidence.Direction == TrackRelationParserRuleDirection.VariantToBase
                    ? stacks.Suggest(track, originals, evidence.RelationTypeCode, SafeOriginal(track, originals, releasesByTrack))
                    : null
            });
        }

        return signals;
    }

    /// <summary>
    /// Reads the version from the title first, such as "Collider (Pangaea Remix)". A title
    /// without a version still names a remix when a remixer is credited.
    /// </summary>
    private static VariantEvidence? FindVariantEvidence(
        Track track,
        TrackRelationParserRule[] rules,
        TrackStackContext stacks)
    {
        RelationSuggestionAnalyzer.TitleToken? title = RelationSuggestionAnalyzer.TrySplitLastParenthetical(track.Title);
        // "(Original Mix)" and "(feat. X)" name the same recording, not a version of it.
        TrackRelationParserRule? rule =
            title is null || TrackMatchTitle.VariantKey(track.Title) == TrackMatchTitle.VariantKey(title.BaseTitle)
                ? null
                : RelationSuggestionAnalyzer.MatchRule(title.Token, rules);

        return true switch
        {
            _ when title is not null && rule is not null =>
                new VariantEvidence(title.BaseTitle, title.Token, rule.RelationTypeCode, rule.Direction),
            _ when stacks.HasRemixer(track.Id) && stacks.IsStackType(CollectionDictionaryDefaults.RemixOfRelationTypeCode) =>
                new VariantEvidence(
                    track.Title,
                    Token: null,
                    CollectionDictionaryDefaults.RemixOfRelationTypeCode,
                    TrackRelationParserRuleDirection.VariantToBase),
            _ => null
        };
    }

    private static bool IsPossibleOriginal(
        Track source,
        Track target,
        VariantEvidence evidence,
        TrackStackContext stacks)
    {
        // An edit of a remix belongs to that remix, but a remix never belongs to another one.
        bool remixersFit = !stacks.HasRemixer(target.Id) ||
            (evidence.RelationTypeCode != CollectionDictionaryDefaults.RemixOfRelationTypeCode &&
                stacks.RemixerIdentity(source.Id) == stacks.RemixerIdentity(target.Id));
        return remixersFit &&
            stacks.ShareMainArtist(source.Id, target.Id) &&
            stacks.Graph.FindRoot(target.Id) is { } root &&
            root.Id != source.Id;
    }

    /// <summary>Confirmation links to the root, so a rejected root rules out its whole stack.</summary>
    private static bool IsRejectedForStack(
        Track source,
        Track target,
        VariantEvidence evidence,
        TrackStackContext stacks,
        HashSet<TrackRelationIdentity> rejectedRelations)
    {
        return stacks.IsStackType(evidence.RelationTypeCode) &&
            stacks.Graph.FindRoot(target.Id) is { } root &&
            HasExpectedRelation(source.Id, root.Id, evidence, rejectedRelations);
    }

    private static Track[] OnePerStack(IEnumerable<Track> originals, TrackStackContext stacks)
    {
        return
        [
            .. originals
                .GroupBy(track => stacks.Graph.FindRoot(track.Id)?.Id)
                .Select(stack => stack.FirstOrDefault(track => track.Id == stack.Key) ?? stack.First())
        ];
    }

    /// <summary>
    /// The original that can be preselected. Tracks without a title look alike, so theirs
    /// must also be the only one on the same release.
    /// </summary>
    private static Track? SafeOriginal(
        Track source,
        IReadOnlyList<Track> originals,
        ILookup<TrackId, ReleaseId> releasesByTrack)
    {
        Track[] candidates = source.HasNoTitle
            ? [.. originals.Where(track => releasesByTrack[track.Id].Intersect(releasesByTrack[source.Id]).Any())]
            : [.. originals];
        return candidates.Length == 1 ? candidates[0] : null;
    }

    private static ReviewWorkbenchSignal RelationGapSignal(
        CollectionId collectionId,
        Track track,
        VariantEvidence evidence,
        IReadOnlyList<Track> originals,
        TrackStackContext stacks)
    {
        bool isTitled = evidence.Token is not null;
        string comparisonKey = string.Join(
            "|",
            evidence.RelationTypeCode,
            evidence.Direction.ToString(),
            RelationSuggestionAnalyzer.NormalizeTitleConservative(evidence.BaseTitle),
            RelationSuggestionAnalyzer.NormalizeTitle(evidence.Token ?? string.Empty));
        return CreateSignal(
            collectionId,
            ReviewWorkbenchCategories.RelationGaps,
            isTitled ? ReviewWorkbenchSubtypes.VariantTitleWithoutRelation : ReviewWorkbenchSubtypes.RemixWithoutStack,
            isTitled ? $"Variant title without track relation: {track.Title}" : $"Remix outside a stack: {track.Title}",
            [
                Target(
                    ReviewWorkbenchTargetKinds.Track,
                    track.Id.Value,
                    track.Title,
                    isTitled ? $"Variant token: {evidence.Token}" : $"Remixer: {stacks.RemixerText(track.Id)}"),
                .. originals.Select(original => Target(
                    ReviewWorkbenchTargetKinds.Track,
                    original.Id.Value,
                    original.Title,
                    isTitled ? "Possible base title" : "Possible original"))
            ],
            comparisonKey,
            ReviewWorkbenchSourceDetectors.TrackRelationRules);
    }

    private static Track[] FindRelationGapTargets(
        Track source,
        string baseTitle,
        IReadOnlyDictionary<string, Track[]> tracksByNormalizedTitle,
        IReadOnlyDictionary<string, Track[]> tracksByConservativeTitle)
    {
        string normalizedBaseTitle = RelationSuggestionAnalyzer.NormalizeTitle(baseTitle);
        Track[] exactTargets =
        [
            .. (tracksByNormalizedTitle.GetValueOrDefault(normalizedBaseTitle) ?? [])
                .Where(track => track.Id != source.Id)
        ];
        if (exactTargets.Length > 0)
        {
            return exactTargets;
        }

        string conservativeBaseTitle = RelationSuggestionAnalyzer.NormalizeTitleConservative(baseTitle);
        return
        [
            .. (tracksByConservativeTitle.GetValueOrDefault(conservativeBaseTitle) ?? [])
                .Where(track => track.Id != source.Id)
        ];
    }

    private static bool HasExpectedRelation(
        TrackId variantTrackId,
        TrackId baseTrackId,
        VariantEvidence evidence,
        HashSet<TrackRelationIdentity> existingRelations)
    {
        TrackRelationIdentity expected = evidence.Direction switch
        {
            TrackRelationParserRuleDirection.VariantToBase => new TrackRelationIdentity(
                variantTrackId,
                baseTrackId,
                evidence.RelationTypeCode),
            TrackRelationParserRuleDirection.BaseToVariant => new TrackRelationIdentity(
                baseTrackId,
                variantTrackId,
                evidence.RelationTypeCode),
            _ => throw new InvalidOperationException("Track relation parser rule direction is not supported")
        };

        return existingRelations.Contains(expected);
    }

    private sealed record VariantEvidence(
        string BaseTitle,
        string? Token,
        string RelationTypeCode,
        TrackRelationParserRuleDirection Direction);

    private readonly record struct TrackRelationIdentity(
        TrackId SourceTrackId,
        TrackId TargetTrackId,
        string RelationType);
}
