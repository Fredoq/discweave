using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace DiscWeave.Api.Tests;

public sealed partial class RecommendedReleaseImportTests
{
    [Fact]
    public async Task Files_added_to_a_wanted_release_make_its_digital_copy_owned()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Compilation()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await AddToWantedAsync(client);

        // Title spelling and a file that Discogs does not list.
        JsonObject session = await ScanAsync(client, "A verified release",
            ("Creeper (Original Mix)", "Benjamin Damage"), ("Izolat (Shed Rmx)", "Phon.o"), ("Hidden", "Shed"));
        JsonNode draft = session["drafts"]![0]!;
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        JsonNode match = Assert.Single((await PostAsync(client, $"{route}/wanted-matches", draft)).AsArray())!;
        Assert.Equal(2, match["matchedTrackCount"]!.GetValue<int>());
        Assert.Equal("digital", match["wantedMediums"]![0]!.GetValue<string>());

        string query = $"?wantedReleaseId={match["releaseId"]}";
        JsonNode plan = await PostAsync(client, $"{route}/confirmation-preflight{query}", draft);
        Assert.Equal("wantedRelease", plan["outcome"]!.GetValue<string>());
        Assert.Equal(1, plan["summary"]!["newTracks"]!.GetValue<int>());
        Assert.Equal(2, plan["summary"]!["reusedTracks"]!.GetValue<int>());
        Assert.Equal(1, plan["summary"]!["updatedReleases"]!.GetValue<int>());
        Assert.Contains("Change digital copy from Wanted to Owned", plan.ToJsonString());

        _ = await PostAsync(client, $"{route}/confirm{query}", null);

        (int releases, int trackCount, int wanted, int _, bool _, int _, int _) = await host.GetExternalCatalogStateAsync();
        Assert.Equal((1, 4, 0), (releases, trackCount, wanted));
        JsonNode release = JsonNode.Parse(await client.GetStringAsync($"/api/releases/{match["releaseId"]}"))!;
        Assert.Equal(["Creeper", "Izolat (Shed Remix)", "Linux", "Hidden"],
            release["tracklist"]!.AsArray().Select(row => row!["title"]!.GetValue<string>()));
        Assert.Equal([1, 1, 0, 1],
            release["tracklist"]!.AsArray().Select(row => row!["linkedLocalFiles"]!.AsArray().Count));
    }

    [Fact]
    public async Task Files_get_a_new_digital_copy_when_only_another_medium_is_wanted()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await AddToWantedAsync(client);
        JsonObject session = await ScanAsync(client, "A verified release", ("A recording", "A test artist"));
        JsonNode draft = session["drafts"]![0]!;
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        JsonNode match = Assert.Single((await PostAsync(client, $"{route}/wanted-matches", draft)).AsArray())!;

        _ = await PostAsync(client, $"{route}/confirm?wantedReleaseId={match["releaseId"]}", null);

        JsonNode items = JsonNode.Parse(await client.GetStringAsync("/api/owned-items"))!["items"]!;
        Assert.Equal(["cd wanted", "digital owned"],
            items.AsArray().Select(item => $"{item!["medium"]!["type"]} {item["status"]}").Order());
    }

    [Fact]
    public async Task Files_linked_to_another_track_relink_the_wanted_row_and_add_missing_sources()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await AddToWantedAsync(client);
        string trackId = await CreateTrackAsync(client, "A recording (Club Mix)", "A test artist");
        JsonObject session = await ScanAsync(client, "A verified release", ("A recording", "A test artist"));
        JsonNode draft = session["drafts"]![0]!;
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        JsonNode match = Assert.Single((await PostAsync(client, $"{route}/wanted-matches", draft)).AsArray())!;
        string releaseRoute = $"/api/releases/{match["releaseId"]}";
        JsonNode before = JsonNode.Parse(await client.GetStringAsync(releaseRoute))!;
        draft["tracks"]![0]!["trackMode"] = "link";
        draft["tracks"]![0]!["selectedTrackId"] = trackId;
        const string musicBrainzId = "77777777-7777-7777-7777-777777777777";
        draft["externalSources"] = new JsonArray(
            Source("discogs", "999", "https://www.discogs.com/release/999"),
            Source("musicbrainz", musicBrainzId, $"https://musicbrainz.org/release/{musicBrainzId}"));
        using HttpResponseMessage save = await client.PutAsJsonAsync(route, draft);
        Assert.True(save.IsSuccessStatusCode, await save.Content.ReadAsStringAsync());

        _ = await PostAsync(client, $"{route}/confirm?wantedReleaseId={match["releaseId"]}", null);

        JsonNode after = JsonNode.Parse(await client.GetStringAsync(releaseRoute))!;
        JsonNode row = Assert.Single(after["tracklist"]!.AsArray())!;
        Assert.Equal(before["tracklist"]![0]!["releaseTrackId"]!.GetValue<string>(), row["releaseTrackId"]!.GetValue<string>());
        Assert.Equal(trackId, row["trackId"]!.GetValue<string>());
        _ = Assert.Single(row["linkedLocalFiles"]!.AsArray());
        Assert.Equal(["12345", musicBrainzId],
            after["externalSources"]!.AsArray().Select(source => source!["externalId"]!.GetValue<string>()).Order());

        static JsonObject Source(string provider, string id, string url)
        {
            return new JsonObject
            {
                ["providerCode"] = provider,
                ["resourceType"] = "release",
                ["externalId"] = id,
                ["sourceUrl"] = url
            };
        }
    }

    [Fact]
    public async Task Files_are_not_offered_a_wanted_release_that_only_shares_the_title()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await AddToWantedAsync(client);
        JsonObject session = await ScanAsync(client, "A verified release", ("Something else", "Another artist"));
        JsonNode draft = session["drafts"]![0]!;
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";

        Assert.Empty((await PostAsync(client, $"{route}/wanted-matches", draft)).AsArray());
    }

    [Fact]
    public async Task Files_cannot_be_added_to_a_release_that_left_wanted()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        JsonObject session = await ScanAsync(client, "A verified release", ("A recording", "A test artist"));
        JsonNode draft = session["drafts"]![0]!;
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        string query = $"?wantedReleaseId={Guid.CreateVersion7()}";

        JsonNode plan = await PostAsync(client, $"{route}/confirmation-preflight{query}", draft);
        Assert.False(plan["canConfirm"]!.GetValue<bool>());
        using HttpResponseMessage confirm = await client.PostAsync($"{route}/confirm{query}", null);
        Assert.Equal(HttpStatusCode.BadRequest, confirm.StatusCode);
        Assert.Contains("release_import.wanted_release_changed", await confirm.Content.ReadAsStringAsync());
    }

    private static async Task AddToWantedAsync(HttpClient client)
    {
        JsonObject session = await CreateDraftAsync(client);
        _ = await PostAsync(client, $"/api/imports/{session["id"]}/drafts/{session["drafts"]![0]!["id"]}/confirm", null);
    }
}
