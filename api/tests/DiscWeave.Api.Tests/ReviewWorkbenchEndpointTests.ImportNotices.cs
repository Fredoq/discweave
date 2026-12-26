using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace DiscWeave.Api.Tests;

public sealed partial class ReviewWorkbenchEndpointTests
{
    [Theory(DisplayName = "Review Workbench leaves out import notices in every state and keeps their records")]
    [InlineData("unpersisted", null)]
    [InlineData("open", "ResolvedBySystem")]
    [InlineData("reopened", "ResolvedBySystem")]
    [InlineData("dismissed", "DismissedByUser")]
    [InlineData("resolved", "ResolvedByUser")]
    public async Task Review_workbench_leaves_out_import_notices_in_every_state_and_keeps_their_records(
        string previousState, string? expectedReason)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid releaseId = await CreateReleaseAsync(client, "Confirmed Import", 2026);
        (Guid sessionId, string stableKey) = await host.SeedConfirmedImportNoticesAsync(releaseId, previousState);
        using JsonDocument before = await GetJsonAsync(client, $"/api/imports/{sessionId}", HttpStatusCode.OK);

        await AssertNoImportItemsAsync(client);
        using JsonDocument refresh = await SendJsonAsync(client.PostAsync("/api/review-workbench/refresh", null), HttpStatusCode.OK);
        await AssertNoImportItemsAsync(client);
        using JsonDocument update = await SendJsonAsync(client.PatchAsJsonAsync(
            $"/api/review-workbench/items/{stableKey}/state", new { state = "reopened" }), HttpStatusCode.NotFound);

        Assert.Equal(expectedReason is null ? null : (expectedReason, previousState == "open" ? string.Empty : "Keep import decision"),
            await host.ReadReviewIssueDecisionAsync(stableKey));
        JsonElement summary = refresh.RootElement.GetProperty("summary");
        Assert.Equal(0, summary.GetProperty("dismissed").GetInt32());
        Assert.Equal(0, summary.GetProperty("resolved").GetInt32());
        using JsonDocument after = await GetJsonAsync(client, $"/api/imports/{sessionId}", HttpStatusCode.OK);
        Assert.Equal(before.RootElement.GetRawText(), after.RootElement.GetRawText());
        Assert.Equal(5, Assert.Single(after.RootElement.GetProperty("drafts").EnumerateArray()).GetProperty("issues").GetArrayLength());
    }

    [Fact(DisplayName = "Review Workbench no longer accepts the import cleanup category")]
    public async Task Review_workbench_no_longer_accepts_the_import_cleanup_category()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        using JsonDocument response = await GetJsonAsync(
            client, "/api/review-workbench/items?category=importCleanup", HttpStatusCode.BadRequest);
        Assert.Equal("review_workbench.category_invalid", response.RootElement.GetProperty("code").GetString());
    }

    [Fact(DisplayName = "Unmapped files move to missing metadata and keep earlier triage decisions")]
    public async Task Unmapped_files_move_to_missing_metadata_and_keep_earlier_triage_decisions()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        LocalAudioFileSeed file = await host.SeedLocalAudioFileAsync("/music/unmapped.flac", "flac", new string('a', 64));
        string stableKey = await host.SeedDismissedUnmappedFileAsync(file.LocalAudioFileId, "/music/unmapped.flac");

        for (int pass = 0; pass < 2; pass++)
        {
            using JsonDocument dismissed = await GetJsonAsync(
                client, "/api/review-workbench/items?category=missingMetadata&state=dismissed", HttpStatusCode.OK);
            JsonElement item = Assert.Single(dismissed.RootElement.GetProperty("items").EnumerateArray());
            Assert.Equal(stableKey, item.GetProperty("stableKey").GetString());
            Assert.Equal("missingMetadata", item.GetProperty("category").GetString());
            using JsonDocument active = await GetJsonAsync(client, "/api/review-workbench/items", HttpStatusCode.OK);
            Assert.DoesNotContain(active.RootElement.GetProperty("items").EnumerateArray(),
                candidate => candidate.GetProperty("subtype").GetString() == "localAudioFilesUnmapped");
            using JsonDocument refresh = await SendJsonAsync(client.PostAsync("/api/review-workbench/refresh", null), HttpStatusCode.OK);
        }
    }

    private static async Task AssertNoImportItemsAsync(HttpClient client)
    {
        foreach (string state in new[] { "active", "dismissed", "resolved" })
        {
            using JsonDocument list = await GetJsonAsync(
                client, $"/api/review-workbench/items?state={state}&limit=100", HttpStatusCode.OK);
            Assert.DoesNotContain(list.RootElement.GetProperty("items").EnumerateArray(),
                item => item.GetProperty("sourceDetector").GetString() == "importReview");
            Assert.False(list.RootElement.GetProperty("categoryCounts").TryGetProperty("importCleanup", out _));
        }
    }
}
