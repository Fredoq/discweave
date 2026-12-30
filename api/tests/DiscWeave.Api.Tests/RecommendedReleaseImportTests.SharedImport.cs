using System.Net.Http.Json;
using System.Text.Json.Nodes;
using DiscWeave.Application.ExternalMetadata;

namespace DiscWeave.Api.Tests;

public sealed partial class RecommendedReleaseImportTests
{
    [Fact]
    public async Task Recommended_releases_share_one_import_that_leaves_the_list_when_every_release_is_decided()
    {
        FakeExternalMetadataProvider provider = Provider();
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, provider));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        (string sessionId, string firstDraftId) = await OpenReleaseAsync(client, "12345");
        provider.ReleaseDetailResult = OtherRelease("67890");
        (string secondSessionId, string secondDraftId) = await OpenReleaseAsync(client, "67890");

        Assert.Equal(sessionId, secondSessionId);
        Assert.NotEqual(firstDraftId, secondDraftId);
        JsonNode import = Assert.Single(await ListImportsAsync(client))!;
        Assert.Equal(2, import["draftCount"]!.GetValue<int>());
        Assert.Equal(2, import["trackCount"]!.GetValue<int>());

        _ = await PostAsync(client, $"/api/imports/{sessionId}/drafts/{firstDraftId}/confirm", null);
        Assert.Equal("readyForReview", Assert.Single(await ListImportsAsync(client))!["status"]!.GetValue<string>());
        _ = await PostAsync(client, $"/api/imports/{sessionId}/drafts/{secondDraftId}/skip", null);
        Assert.Empty(await ListImportsAsync(client));
        Assert.Equal("completed", Assert.Single(await ListImportsAsync(client, true))!["status"]!.GetValue<string>());

        (string nextSessionId, string _) = await OpenReleaseAsync(client, "67890");
        Assert.NotEqual(sessionId, nextSessionId);
        _ = Assert.Single(await ListImportsAsync(client));
    }

    [Fact]
    public async Task Recommended_release_waiting_for_review_is_opened_again_with_its_edits()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        (string, string)[] opened = await Task.WhenAll(OpenReleaseAsync(client, "12345"), OpenReleaseAsync(client, "12345"));
        (string sessionId, string draftId) = Assert.Single(opened.Distinct());
        JsonNode session = JsonNode.Parse(await client.GetStringAsync($"/api/imports/{sessionId}"))!;
        JsonObject draft = Assert.Single(session["drafts"]!.AsArray())!.AsObject();
        draft["title"] = "My own title";
        using HttpResponseMessage save = await client.PutAsync(
            $"/api/imports/{sessionId}/drafts/{draftId}", JsonContent.Create(draft));
        Assert.True(save.IsSuccessStatusCode);

        Assert.Equal((sessionId, draftId), await OpenReleaseAsync(client, "12345"));
        JsonNode reopened = JsonNode.Parse(await client.GetStringAsync($"/api/imports/{sessionId}"))!;
        Assert.Equal("My own title", Assert.Single(reopened["drafts"]!.AsArray())!["title"]!.GetValue<string>());
    }

    [Fact]
    public async Task Recommended_release_does_not_reopen_an_archived_import()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        (string sessionId, string _) = await OpenReleaseAsync(client, "12345");
        _ = await PostAsync(client, $"/api/imports/{sessionId}/archive", null);

        (string nextSessionId, string _) = await OpenReleaseAsync(client, "12345");

        Assert.NotEqual(sessionId, nextSessionId);
    }

    [Fact]
    public async Task Recommended_release_added_while_the_last_one_is_skipped_stays_open_for_review()
    {
        FakeExternalMetadataProvider provider = Provider();
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, provider));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        (string sessionId, string draftId) = await OpenReleaseAsync(client, "12345");
        provider.ReleaseDetailResult = OtherRelease("67890");

        Task<JsonNode> skip = PostAsync(client, $"/api/imports/{sessionId}/drafts/{draftId}/skip", null);
        Task<(string SessionId, string DraftId)> add = OpenReleaseAsync(client, "67890");
        await Task.WhenAll(skip, add);

        JsonNode open = Assert.Single(await ListImportsAsync(client))!;
        Assert.Equal((await add).SessionId, open["id"]!.GetValue<string>());
        Assert.Equal("readyForReview", open["status"]!.GetValue<string>());
    }

    private static ExternalMetadataResult<ExternalMetadataReleaseDetail> OtherRelease(string id)
    {
        return Provider(id: id, url: $"https://www.discogs.com/release/{id}", title: "Another release").ReleaseDetailResult;
    }

    private static async Task<JsonArray> ListImportsAsync(HttpClient client, bool includeArchived = false)
    {
        string flag = includeArchived ? "true" : "false";
        return JsonNode.Parse(await client.GetStringAsync($"/api/imports?includeArchived={flag}"))!["items"]!.AsArray();
    }
}
