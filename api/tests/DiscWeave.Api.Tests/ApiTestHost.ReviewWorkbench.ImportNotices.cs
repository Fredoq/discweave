using System.Text.Json;
using DiscWeave.Api.Features.ReviewWorkbench;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.Review;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DiscWeave.Api.Tests;

internal sealed partial class ApiTestHost
{
    public async Task<(string Reason, string Note)?> ReadReviewIssueDecisionAsync(string stableKey)
    {
        await using AsyncServiceScope scope = _factory.Services.CreateAsyncScope();
        DiscWeaveDbContext context = scope.ServiceProvider.GetRequiredService<DiscWeaveDbContext>();
        CollectionReviewIssueState? state = await context.CollectionReviewIssueStates
            .SingleOrDefaultAsync(state => state.CollectionId == DefaultCollectionId && state.StableKey == stableKey);
        return state is null ? null : (state.Reason.ToString(), state.Note);
    }

    public async Task<(Guid SessionId, string StableKey)> SeedConfirmedImportNoticesAsync(Guid releaseId, string state)
    {
        await using AsyncServiceScope scope = _factory.Services.CreateAsyncScope();
        DiscWeaveDbContext context = scope.ServiceProvider.GetRequiredService<DiscWeaveDbContext>();
        DateTimeOffset now = DateTimeOffset.UtcNow;
        var sessionId = ReleaseImportSessionId.New();
        var draftId = ReleaseImportDraftId.New();
        var session = ReleaseImportSession.Create(DefaultCollectionId, sessionId, "/music/import-notices", now);
        var draft = ReleaseImportDraft.Create(DefaultCollectionId, sessionId, draftId, "/music/import-notices/album", "album");
        var issue = new ImportReviewIssue(ImportIssueCodes.PatternUnmatched, "Release folder name did not match active import patterns");
        draft.UpdateEditableFields(new ReleaseImportDraftEditableFields(
            "Confirmed Import", "album", Optional.Missing<string>(), Optional.Missing<string>(),
            Optional.Missing<DateOnly>(), Optional.From(2026), false, false, Optional.From("/music/import-notices/album/cover.jpg"),
            ["Import Artist"], [], [], [], [], [], true,
            [
                issue,
                new ImportReviewIssue(ImportIssueCodes.PartialReleaseDate, "Release date has unknown month or day"),
                new ImportReviewIssue("release_import.cover_too_large", "Selected cover image is too large to attach to the import draft"),
                new ImportReviewIssue("release_import.loose_file_album_tag_conflict", "Selected loose files have conflicting album tag hints"),
                new ImportReviewIssue("release_import_relation.target_missing", "Relation was skipped")
            ]));
        draft.Confirm(new ReleaseId(releaseId));
        session.UpdateCounts(1, 0, 0, 0, now);
        session.Complete(now);
        _ = context.ReleaseImportSessions.Add(session);
        _ = context.ReleaseImportDrafts.Add(draft);

        ReviewWorkbenchSignalTarget[] targets =
        [
            new() { Kind = "release", Id = releaseId, Title = draft.Title },
            new() { Kind = "importSession", Id = sessionId.Value, Title = "Import session: /music/import-notices" }
        ];
        string stableKey = ReviewWorkbenchStableKey.Create(DefaultCollectionId, "importCleanup", "confirmedImportWarnings",
            "importReview", targets, $"{draftId.Value:D}|{issue.Code}|{issue.Message}");
        if (state != "unpersisted")
        {
            var persisted = CollectionReviewIssueState.Create(DefaultCollectionId, CollectionReviewIssueStateId.New(),
                new CollectionReviewIssueSnapshot
                {
                    StableKey = stableKey,
                    Category = "importCleanup",
                    Subtype = "confirmedImportWarnings",
                    Title = $"Import warning: {draft.Title} - {issue.Message}",
                    SourceDetector = "importReview",
                    TargetsJson = JsonSerializer.Serialize(targets, JsonSerializerOptions.Web)
                }, now);
            switch (state)
            {
                case "open":
                    break;
                case "reopened":
                    persisted.Reopen(now, "Keep import decision");
                    break;
                case "dismissed":
                    persisted.Dismiss(now, "Keep import decision");
                    break;
                case "resolved":
                    persisted.ResolveByUser(now, "Keep import decision");
                    break;
                default:
                    throw new ArgumentOutOfRangeException(nameof(state), state, "Unsupported review fixture state");
            }
            _ = context.CollectionReviewIssueStates.Add(persisted);
        }
        _ = await context.SaveChangesAsync();
        return (sessionId.Value, stableKey);
    }

    /// <summary>Stores a decision made while unmapped files still belonged to the import category.</summary>
    public async Task<string> SeedDismissedUnmappedFileAsync(Guid fileId, string path)
    {
        await using AsyncServiceScope scope = _factory.Services.CreateAsyncScope();
        DiscWeaveDbContext context = scope.ServiceProvider.GetRequiredService<DiscWeaveDbContext>();
        ReviewWorkbenchSignalTarget[] targets = [new() { Kind = "localAudioFile", Id = fileId, Title = path }];
        string stableKey = ReviewWorkbenchStableKey.Create(
            DefaultCollectionId, "importCleanup", "localAudioFilesUnmapped", "catalogQuality", targets, comparisonKey: null);
        DateTimeOffset now = DateTimeOffset.UtcNow.AddDays(-1);
        var state = CollectionReviewIssueState.Create(DefaultCollectionId, CollectionReviewIssueStateId.New(),
            new CollectionReviewIssueSnapshot
            {
                StableKey = stableKey,
                Category = "importCleanup",
                Subtype = "localAudioFilesUnmapped",
                Title = $"Local audio file is not mapped to a release track: {path}",
                SourceDetector = "catalogQuality",
                TargetsJson = JsonSerializer.Serialize(targets, JsonSerializerOptions.Web)
            }, now);
        state.Dismiss(now, "Keep file decision");
        _ = context.CollectionReviewIssueStates.Add(state);
        _ = await context.SaveChangesAsync();
        return stableKey;
    }
}
