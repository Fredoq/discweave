using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace DiscWeave.Api.Tests;

public sealed partial class RecommendedReleaseImportTests
{
    [Theory]
    [InlineData("digital", 1)]
    [InlineData("vinyl", 0)]
    public async Task Recommended_release_can_be_added_as_owned_with_files_of_linked_tracks(string medium, int fileCount)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Compilation()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        JsonObject scan = await ScanAsync(client, "Earlier single", ("Creeper", "Benjamin Damage"));
        _ = await PostAsync(client, $"/api/imports/{scan["id"]}/drafts/{scan["drafts"]![0]!["id"]}/confirm", null);
        JsonNode tracks = JsonNode.Parse(await client.GetStringAsync("/api/tracks"))!;

        JsonObject session = await CreateDraftAsync(client);
        JsonObject draft = session["drafts"]![0]!.AsObject();
        draft["tracks"]![0]!["trackMode"] = "link";
        draft["tracks"]![0]!["selectedTrackId"] = tracks["items"]![0]!["id"]!.GetValue<string>();
        JsonObject mediumIntent = new() { ["kind"] = medium };
        if (medium == "vinyl")
        {
            mediumIntent["formatDescription"] = "LP";
        }

        draft["collectionItemIntent"] = new JsonObject { ["kind"] = "newOwned", ["medium"] = mediumIntent };
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        JsonNode plan = await PostAsync(client, $"{route}/confirmation-preflight", draft);
        Assert.Contains(medium == "digital" ? "Create digital owned item" : "Add owned copy to collection", plan.ToJsonString());
        Assert.Equal(medium == "digital" ? 1 : 0, plan["summary"]!["newDigitalOwnedItems"]!.GetValue<int>());
        Assert.Equal(fileCount, plan["summary"]!["newDigitalTrackFileLinks"]!.GetValue<int>());
        Assert.Equal(fileCount, plan["tracks"]!.AsArray().Count(track => track!["fileLinkAction"]!.GetValue<string>() == "create"));
        using HttpResponseMessage save = await client.PutAsJsonAsync(route, draft);
        Assert.True(save.IsSuccessStatusCode, await save.Content.ReadAsStringAsync());
        _ = await PostAsync(client, $"{route}/confirm", null);

        JsonNode items = JsonNode.Parse(await client.GetStringAsync("/api/owned-items"))!["items"]!;
        Assert.Equal(new[] { "digital owned", $"{medium} owned" }.Order(),
            items.AsArray().Select(item => $"{item!["medium"]!["type"]} {item["status"]}").Order());
        JsonNode release = JsonNode.Parse(await client.GetStringAsync("/api/releases"))!["items"]!.AsArray()
            .Single(item => item!["title"]!.GetValue<string>() == "A verified release")!;
        JsonNode detail = JsonNode.Parse(await client.GetStringAsync($"/api/releases/{release["id"]}"))!;
        Assert.Equal([fileCount, 0, 0],
            detail["tracklist"]!.AsArray().Select(row => row!["linkedLocalFiles"]!.AsArray().Count));
    }

    private static async Task<JsonObject> ScanAsync(
        HttpClient client, string album, params (string Title, string Artist)[] files)
    {
        const string root = "/music/wanted";
        JsonNode session = await PostAsync(client, "/api/imports/desktop-folder-scans", new
        {
            sourceRoot = root,
            ignoredFileCount = 0,
            diagnostics = Array.Empty<object>(),
            files = files.Select((file, index) => new
            {
                filePath = $"{root}/{album}/{index + 1:00} {file.Title}.flac",
                relativePath = $"{album}/{index + 1:00} {file.Title}.flac",
                format = "flac",
                sizeBytes = 9,
                lastModifiedAt = DateTimeOffset.UnixEpoch,
                audioMetadata = new
                {
                    title = file.Title,
                    artists = new[] { file.Artist },
                    albumTitle = album,
                    albumArtists = files.Select(item => item.Artist).Distinct().Count() == 1
                        ? new[] { file.Artist }
                        : ["Various Artists"],
                    trackNumber = index + 1
                }
            }).ToArray()
        });
        return session.AsObject();
    }

    private static async Task<JsonNode> PostAsync(HttpClient client, string route, object? body)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync(route, body);
        string payload = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, payload);
        return JsonNode.Parse(payload)!;
    }
}
