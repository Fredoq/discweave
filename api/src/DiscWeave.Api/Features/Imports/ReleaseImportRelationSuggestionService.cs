using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.Settings;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

internal static class ReleaseImportRelationSuggestionService
{
    public static async Task GenerateAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportSessionId sessionId,
        CancellationToken cancellationToken,
        ReleaseImportDraftId? onlyDraftId = null)
    {
        string[] activeRelationTypeCodeValues = await context.CollectionDictionaryEntries.AsNoTracking()
            .Where(entry => entry.CollectionId == collectionId &&
                entry.Kind == DictionaryKind.TrackRelationType &&
                entry.IsActive)
            .Select(entry => entry.Code)
            .ToArrayAsync(cancellationToken);
        HashSet<string> activeRelationTypeCodes = [.. activeRelationTypeCodeValues];
        if (activeRelationTypeCodes.Count == 0)
        {
            return;
        }

        TrackRelationParserRule[] rules = await context.TrackRelationParserRules.AsNoTracking()
            .Where(rule => rule.CollectionId == collectionId &&
                rule.IsActive &&
                rule.MatchMode == TrackRelationParserRuleMatchMode.ExactLastParentheticalToken &&
                activeRelationTypeCodes.Contains(rule.RelationTypeCode))
            .OrderBy(rule => rule.SortOrder)
            .ThenBy(rule => rule.RelationTypeCode)
            .ThenBy(rule => rule.Alias)
            .ToArrayAsync(cancellationToken);
        if (rules.Length == 0)
        {
            return;
        }

        ReleaseImportDraft[] drafts = await context.ReleaseImportDrafts.AsNoTracking()
            .Where(draft => draft.CollectionId == collectionId && draft.SessionId == sessionId &&
                (onlyDraftId == null || draft.Id == onlyDraftId))
            .ToArrayAsync(cancellationToken);
        if (drafts.Length == 0)
        {
            return;
        }

        ReleaseImportDraftId[] draftIds = [.. drafts.Select(draft => draft.Id)];
        ReleaseImportDraftTrack[] draftTracks = await context.ReleaseImportDraftTracks.AsNoTracking()
            .Where(track => track.CollectionId == collectionId && draftIds.Contains(track.DraftId))
            .ToArrayAsync(cancellationToken);
        ReleaseImportDraftTrack[] candidateDraftTracks = [.. draftTracks.Where(track => !track.IsSkipped)];
        if (candidateDraftTracks.Length == 0)
        {
            return;
        }

        Track[] existingTracks = await context.Tracks.AsNoTracking()
            .Where(track => track.CollectionId == collectionId)
            .ToArrayAsync(cancellationToken);
        ImportRelationTargetLookup targets = await ImportRelationTargetLookup.LoadAsync(
            context,
            collectionId,
            drafts,
            candidateDraftTracks,
            existingTracks,
            await ImportMainArtistLookup.LoadAsync(context, collectionId, cancellationToken),
            cancellationToken);

        HashSet<ExistingSuggestionKey> existingSuggestionKeys = [.. (await context.ReleaseImportRelationSuggestions.AsNoTracking()
            .Where(suggestion => suggestion.CollectionId == collectionId && suggestion.SessionId == sessionId)
            .ToArrayAsync(cancellationToken))
            .Select(suggestion => new ExistingSuggestionKey(
                suggestion.SuggestedPayload.Source.TrackId,
                RelationSuggestionAnalyzer.NormalizeTitle(suggestion.Token)))];
        var generationContext = new RelationSuggestionGenerationContext
        {
            CollectionId = collectionId,
            SessionId = sessionId,
            Rules = rules,
            Targets = targets,
            ExistingSuggestionKeys = existingSuggestionKeys
        };

        foreach (ReleaseImportDraftTrack sourceTrack in candidateDraftTracks)
        {
            ReleaseImportRelationSuggestion? suggestion = TryCreateSuggestion(
                sourceTrack,
                generationContext);
            if (suggestion is null)
            {
                continue;
            }

            _ = context.ReleaseImportRelationSuggestions.Add(suggestion);
        }

        _ = await context.SaveChangesAsync(cancellationToken);
    }

    private static ReleaseImportRelationSuggestion? TryCreateSuggestion(
        ReleaseImportDraftTrack sourceTrack,
        RelationSuggestionGenerationContext generationContext)
    {
        RelationSuggestionAnalyzer.TitleToken? titleToken = RelationSuggestionAnalyzer.TrySplitLastParenthetical(sourceTrack.Title);
        if (titleToken is null)
        {
            return null;
        }

        TrackRelationParserRule? rule = RelationSuggestionAnalyzer.MatchRule(titleToken.Token, generationContext.Rules);
        if (rule is null)
        {
            return null;
        }

        ImportRelationTargets targets = generationContext.Targets.Find(sourceTrack, titleToken.BaseTitle);
        if (targets.IsEmpty)
        {
            return null;
        }

        ReleaseImportRelationSuggestionPayload? payload = CreatePayload(rule, sourceTrack, targets);
        if (payload is null)
        {
            return null;
        }

        var existingKey = new ExistingSuggestionKey(payload.Source.TrackId, RelationSuggestionAnalyzer.NormalizeTitle(titleToken.Token));
        return generationContext.ExistingSuggestionKeys.Add(existingKey)
            ? ReleaseImportRelationSuggestion.Create(
                generationContext.CollectionId,
                generationContext.SessionId,
                sourceTrack.DraftId,
                ReleaseImportRelationSuggestionId.New(),
                titleToken.Token,
                rule.Confidence,
                payload)
            : null;
    }

    private static ReleaseImportRelationSuggestionPayload? CreatePayload(
        TrackRelationParserRule rule,
        ReleaseImportDraftTrack sourceTrack,
        ImportRelationTargets targets)
    {
        return rule.Direction switch
        {
            TrackRelationParserRuleDirection.VariantToBase => new ReleaseImportRelationSuggestionPayload(
                ReleaseImportRelationSuggestionEndpoint.ForDraftTrack(sourceTrack.Id),
                targets.Preselected(sourceTrack.HasNoTitle),
                rule.RelationTypeCode),
            TrackRelationParserRuleDirection.BaseToVariant => CreateBaseToVariantPayload(rule, sourceTrack, targets),
            _ => null
        };
    }

    private static ReleaseImportRelationSuggestionPayload? CreateBaseToVariantPayload(
        TrackRelationParserRule rule,
        ReleaseImportDraftTrack sourceTrack,
        ImportRelationTargets targets)
    {
        return targets.DraftTracks.Count == 1
            ? new ReleaseImportRelationSuggestionPayload(
                ReleaseImportRelationSuggestionEndpoint.ForDraftTrack(targets.DraftTracks[0].Id),
                ReleaseImportRelationSuggestionEndpoint.ForDraftTrack(sourceTrack.Id),
                rule.RelationTypeCode)
            : null;
    }

    private sealed record ExistingSuggestionKey(Guid SourceTrackId, string NormalizedToken);

    private sealed class RelationSuggestionGenerationContext
    {
        public required CollectionId CollectionId { get; init; }
        public required ReleaseImportSessionId SessionId { get; init; }
        public required IReadOnlyList<TrackRelationParserRule> Rules { get; init; }
        public required ImportRelationTargetLookup Targets { get; init; }
        public required HashSet<ExistingSuggestionKey> ExistingSuggestionKeys { get; init; }
    }
}
