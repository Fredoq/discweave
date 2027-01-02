using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace DiscWeave.Api.Tests;

public sealed partial class RecommendedReleaseImportTests
{
    [Fact]
    public async Task Folder_import_takes_missing_tracks_and_their_files_from_the_collection()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await ImportFolderAsync(client, "Get Dumb", ("Creeper", "Shed"), ("Linux", "Shed"));
        JsonNode[] owned = await ReadTracksAsync(client);

        // The same title and artist as the release that holds the other two files.
        JsonObject session = await ScanAsync(client, "Get Dumb", ("Izolat", "Shed"));
        JsonNode draft = session["drafts"]![0]!;
        draft["tracks"]![0]!["position"] = 2;
        draft["tracks"]!.AsArray().Add(CollectionRow(owned, "Creeper", 1));
        draft["tracks"]!.AsArray().Add(CollectionRow(owned, "Linux", 3));
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";

        JsonNode plan = await PostAsync(client, $"{route}/confirmation-preflight", draft);
        Assert.True(plan["canConfirm"]!.GetValue<bool>(), plan.ToJsonString());
        Assert.Equal(1, plan["summary"]!["newReleases"]!.GetValue<int>());
        Assert.Equal(1, plan["summary"]!["newTracks"]!.GetValue<int>());
        Assert.Equal(2, plan["summary"]!["reusedTracks"]!.GetValue<int>());
        Assert.Equal(3, plan["summary"]!["newDigitalTrackFileLinks"]!.GetValue<int>());
        _ = Assert.Single((await ReadDraftAsync(client, session))["tracks"]!.AsArray());

        await SaveAsync(client, route, draft);
        Assert.Equal(3, (await ReadDraftAsync(client, session))["tracks"]!.AsArray().Count);
        _ = await PostAsync(client, $"{route}/confirm", null);

        JsonNode[] releases = await ReadReleasesAsync(client, "Get Dumb");
        Assert.Equal(2, releases.Length);
        JsonNode added = Assert.Single(releases, release => release["tracklist"]!.AsArray().Count == 3);
        Assert.Equal(["Creeper", "Izolat", "Linux"],
            added["tracklist"]!.AsArray().Select(row => row!["title"]!.GetValue<string>()));
        Assert.Equal([1, 1, 1], FileCounts(added));
        Assert.Equal(3, (await ReadTracksAsync(client)).Length);
    }

    [Fact]
    public async Task Saving_a_folder_draft_removes_only_rows_without_a_file()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await ImportFolderAsync(client, "Earlier single", ("Creeper", "Shed"));
        JsonObject session = await ScanAsync(client, "New EP", ("Izolat", "Shed"));
        JsonNode draft = session["drafts"]![0]!;
        JsonNode fileRow = draft["tracks"]![0]!.DeepClone();
        draft["tracks"]!.AsArray().Add(CollectionRow(await ReadTracksAsync(client), "Creeper", 2));
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        await SaveAsync(client, route, draft);

        draft["tracks"] = new JsonArray();
        await SaveAsync(client, route, draft);

        JsonNode left = Assert.Single((await ReadDraftAsync(client, session))["tracks"]!.AsArray())!;
        Assert.Equal(fileRow["id"]!.GetValue<string>(), left["id"]!.GetValue<string>());

        // A row can only be added when the request says that it has no file.
        draft["tracks"] = new JsonArray(new JsonObject
        {
            ["id"] = Guid.CreateVersion7().ToString(),
            ["title"] = "Unknown",
            ["trackMode"] = "create"
        });
        using HttpResponseMessage unknown = await client.PutAsJsonAsync(route, draft);
        Assert.Equal(HttpStatusCode.BadRequest, unknown.StatusCode);
        Assert.Contains("release_import.track_not_found", await unknown.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Wanted_release_also_gets_files_that_its_tracks_have_elsewhere()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Compilation()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await ImportFolderAsync(client, "Earlier single", ("Creeper", "Benjamin Damage"));
        await AddCompilationAsync(client, "newWanted");

        JsonObject session = await ScanAsync(client, "A verified release", ("Izolat (Shed Remix)", "Phon.o"));
        JsonNode draft = session["drafts"]![0]!;
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        JsonNode match = Assert.Single((await PostAsync(client, $"{route}/wanted-matches", draft)).AsArray())!;
        string query = $"?wantedReleaseId={match["releaseId"]}";
        JsonNode plan = await PostAsync(client, $"{route}/confirmation-preflight{query}", draft);
        Assert.Equal(2, plan["summary"]!["newDigitalTrackFileLinks"]!.GetValue<int>());
        _ = await PostAsync(client, $"{route}/confirm{query}", null);

        Assert.Equal([1, 1, 0], FileCounts(Assert.Single(await ReadReleasesAsync(client, "A verified release"))));
    }

    [Fact]
    public async Task Files_fill_the_gaps_of_a_release_that_is_already_in_the_collection()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Compilation()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await ImportFolderAsync(client, "Earlier single", ("Creeper", "Benjamin Damage"));
        await AddCompilationAsync(client, "newOwned");

        JsonObject session = await ScanAsync(client, "A verified release", ("Izolat (Shed Remix)", "Phon.o"));
        JsonNode draft = session["drafts"]![0]!;
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        JsonNode match = Assert.Single((await PostAsync(client, $"{route}/wanted-matches", draft)).AsArray())!;
        Assert.Empty(match["wantedMediums"]!.AsArray());
        Assert.True(match["hasDigitalCopy"]!.GetValue<bool>());
        Assert.Equal(1, match["matchedTrackCount"]!.GetValue<int>());
        _ = await PostAsync(client, $"{route}/confirm?wantedReleaseId={match["releaseId"]}", null);

        Assert.Equal([1, 1, 0], FileCounts(Assert.Single(await ReadReleasesAsync(client, "A verified release"))));
        Assert.Equal(2, JsonNode.Parse(await client.GetStringAsync("/api/owned-items"))!["items"]!.AsArray().Count);

        // The row has a file now, so another copy of the file is not offered this release.
        JsonObject again = await ScanAsync(client, "A verified release", ("Izolat (Shed Remix)", "Phon.o"), ("Creeper", "Benjamin Damage"));
        JsonNode againDraft = again["drafts"]![0]!;
        string againRoute = $"/api/imports/{again["id"]}/drafts/{againDraft["id"]}";
        Assert.Empty((await PostAsync(client, $"{againRoute}/wanted-matches", againDraft)).AsArray());
        using HttpResponseMessage confirm = await client.PostAsync(
            $"{againRoute}/confirm?wantedReleaseId={match["releaseId"]}", null);
        Assert.Equal(HttpStatusCode.BadRequest, confirm.StatusCode);
        Assert.Contains("release_import.wanted_release_changed", await confirm.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Collection_track_never_takes_over_a_row_that_has_the_file_of_another_track(bool hasWantedCopy)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Compilation()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await ImportFolderAsync(client, "Earlier single", ("Creeper", "Benjamin Damage"));
        await AddCompilationAsync(client, "newOwned");
        JsonNode before = Assert.Single(await ReadReleasesAsync(client, "A verified release"));
        if (hasWantedCopy)
        {
            _ = await PostAsync(client, "/api/owned-items", new
            {
                releaseId = before["id"]!.GetValue<string>(),
                status = "wanted",
                medium = new { type = "vinyl", description = "LP" }
            });
        }

        string otherTrackId = await CreateTrackAsync(client, "Creeper", "Another artist");
        JsonObject session = await ScanAsync(client, "A verified release", ("Izolat (Shed Remix)", "Phon.o"));
        JsonNode draft = session["drafts"]![0]!;
        draft["tracks"]![0]!["position"] = 2;
        JsonObject row = CollectionRow(
            [new JsonObject { ["id"] = otherTrackId, ["title"] = "Creeper" }], "Creeper", 1);
        draft["tracks"]!.AsArray().Add(row);
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        await SaveAsync(client, route, draft);
        _ = await PostAsync(client, $"{route}/confirm?wantedReleaseId={before["id"]}", null);

        JsonNode after = Assert.Single(await ReadReleasesAsync(client, "A verified release"));
        JsonNode kept = after["tracklist"]![0]!;
        Assert.Equal(before["tracklist"]![0]!["trackId"]!.GetValue<string>(), kept["trackId"]!.GetValue<string>());
        _ = Assert.Single(kept["linkedLocalFiles"]!.AsArray());
        JsonNode added = Assert.Single(after["tracklist"]!.AsArray(),
            item => item!["trackId"]?.GetValue<string>() == otherTrackId)!;
        Assert.Empty(added["linkedLocalFiles"]!.AsArray());
    }

    [Theory]
    [InlineData("tracks")]
    [InlineData("artistCredits")]
    [InlineData("trackArtistCredits")]
    public async Task Tracklist_matches_reject_empty_entries(string emptyEntryIn)
    {
        JsonObject body = emptyEntryIn == "trackArtistCredits"
            ? new JsonObject
            {
                ["tracks"] = new JsonArray(new JsonObject
                {
                    ["title"] = "Creeper",
                    ["artistCredits"] = new JsonArray((JsonNode?)null)
                })
            }
            : new JsonObject { [emptyEntryIn] = new JsonArray((JsonNode?)null) };
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/imports/track-matches", body);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("release_import.track_matches_invalid", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Tracklist_matches_follow_the_requested_order_and_tell_which_tracks_have_a_file()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        await ImportFolderAsync(client, "Earlier single", ("Creeper", "Shed"));
        _ = await CreateTrackAsync(client, "Linux", "Shed");
        static object Credit(string name)
        {
            return new { name, role = "mainArtist" };
        }

        JsonArray matches = (await PostAsync(client, "/api/imports/track-matches", new
        {
            isVariousArtists = false,
            artistCredits = new[] { Credit("Shed") },
            tracks = new object[]
            {
                new { title = "Nothing like it", artistCredits = Array.Empty<object>(), inheritReleaseArtistCredits = true },
                new { title = "Creeper", artistCredits = Array.Empty<object>(), inheritReleaseArtistCredits = true },
                new { title = "Linux", artistCredits = new[] { Credit("Shed") }, inheritReleaseArtistCredits = false }
            }
        })).AsArray();

        Assert.Equal([0, 1, 1], matches.Select(row => row!.AsArray().Count));
        Assert.Equal("exact", matches[1]![0]!["match"]!.GetValue<string>());
        Assert.True(matches[1]![0]!["hasFile"]!.GetValue<bool>());
        Assert.False(matches[2]![0]!["hasFile"]!.GetValue<bool>());
    }

    private static JsonObject CollectionRow(JsonNode[] tracks, string title, int position)
    {
        JsonNode track = tracks.Single(item => item["title"]!.GetValue<string>() == title);
        return new JsonObject
        {
            ["id"] = Guid.CreateVersion7().ToString(),
            ["position"] = position,
            ["title"] = title,
            ["isWithoutFile"] = true,
            ["artistCredits"] = new JsonArray(),
            ["inheritReleaseArtistCredits"] = true,
            ["trackMode"] = "link",
            ["selectedTrackId"] = track["id"]!.GetValue<string>()
        };
    }

    private static async Task ImportFolderAsync(
        HttpClient client, string album, params (string Title, string Artist)[] files)
    {
        JsonObject scan = await ScanAsync(client, album, files);
        _ = await PostAsync(client, $"/api/imports/{scan["id"]}/drafts/{scan["drafts"]![0]!["id"]}/confirm", null);
    }

    /// <summary>Adds the Discogs release with a digital copy, linked to the first track of the collection.</summary>
    private static async Task AddCompilationAsync(HttpClient client, string intent)
    {
        JsonObject session = await CreateDraftAsync(client);
        JsonNode draft = session["drafts"]![0]!;
        draft["tracks"]![0]!["trackMode"] = "link";
        draft["tracks"]![0]!["selectedTrackId"] = (await ReadTracksAsync(client))[0]["id"]!.GetValue<string>();
        draft["collectionItemIntent"] = new JsonObject
        {
            ["kind"] = intent,
            ["medium"] = new JsonObject { ["kind"] = "digital" }
        };
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        await SaveAsync(client, route, draft);
        _ = await PostAsync(client, $"{route}/confirm", null);
    }

    private static async Task SaveAsync(HttpClient client, string route, JsonNode draft)
    {
        using HttpResponseMessage save = await client.PutAsJsonAsync(route, draft);
        Assert.True(save.IsSuccessStatusCode, await save.Content.ReadAsStringAsync());
    }

    private static async Task<JsonNode> ReadDraftAsync(HttpClient client, JsonNode session)
    {
        return JsonNode.Parse(await client.GetStringAsync($"/api/imports/{session["id"]}"))!["drafts"]![0]!;
    }

    private static async Task<JsonNode[]> ReadTracksAsync(HttpClient client)
    {
        return [.. JsonNode.Parse(await client.GetStringAsync("/api/tracks"))!["items"]!.AsArray().Select(item => item!)];
    }

    private static async Task<JsonNode[]> ReadReleasesAsync(HttpClient client, string title)
    {
        JsonNode list = JsonNode.Parse(await client.GetStringAsync("/api/releases"))!;
        List<JsonNode> releases = [];
        foreach (JsonNode? item in list["items"]!.AsArray().Where(item => item!["title"]!.GetValue<string>() == title))
        {
            releases.Add(JsonNode.Parse(await client.GetStringAsync($"/api/releases/{item!["id"]}"))!);
        }

        return [.. releases];
    }

    private static IEnumerable<int> FileCounts(JsonNode release)
    {
        return release["tracklist"]!.AsArray().Select(row => row!["linkedLocalFiles"]!.AsArray().Count);
    }
}
