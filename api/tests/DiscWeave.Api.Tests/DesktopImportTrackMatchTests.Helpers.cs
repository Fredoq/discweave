using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace DiscWeave.Api.Tests;

public sealed partial class DesktopImportTrackMatchTests
{
    private static async Task<JsonElement[]> ScanMatchesAsync(HttpClient client, string title, string artist, int? durationSeconds)
    {
        using JsonDocument scan = await ScanAsync(client, artist, (title, durationSeconds));
        return [.. scan.RootElement.GetProperty("drafts")[0].GetProperty("tracks")[0].GetProperty("trackSuggestions")
            .EnumerateArray().Select(match => match.Clone())];
    }

    private static async Task<JsonDocument> ScanAsync(
        HttpClient client,
        string artist,
        params (string Title, int? DurationSeconds)[] files)
    {
        string root = Path.Combine(Path.GetTempPath(), "discweave-track-matches");
        using HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/imports/desktop-folder-scans",
            new
            {
                sourceRoot = root,
                ignoredFileCount = 0,
                diagnostics = Array.Empty<object>(),
                files = files.Select((file, index) => new
                {
                    filePath = Path.Combine(root, "Release", $"{index + 1:00} Track.flac"),
                    relativePath = Path.Combine("Release", $"{index + 1:00} Track.flac"),
                    format = "flac",
                    sizeBytes = 4,
                    lastModifiedAt = DateTimeOffset.UtcNow,
                    audioMetadata = new
                    {
                        title = file.Title,
                        artists = new[] { artist },
                        albumTitle = "Release",
                        albumArtists = new[] { artist },
                        durationSeconds = file.DurationSeconds,
                        trackNumber = index + 1
                    }
                })
            });
        JsonDocument document = await ReadJsonAsync(response);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return document;
    }

    private static async Task<JsonElement> SaveAndReopenRowAsync(HttpClient client, string session, JsonNode draft)
    {
        using HttpResponseMessage saved = await client.PutAsJsonAsync($"{session}/drafts/{draft["id"]}", draft);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        using JsonDocument reopened = await GetJsonAsync(client, session);
        return reopened.RootElement.GetProperty("drafts")[0].GetProperty("tracks")[0].Clone();
    }

    private static Task<Guid> CreateArtistAsync(HttpClient client, string name)
    {
        return CreateAsync(client, "/api/artists", new { name, type = "person" });
    }

    private static Task<Guid> CreateAliasAsync(HttpClient client, Guid alias, Guid artist)
    {
        return CreateAsync(client, "/api/artist-relations", new { sourceArtistId = alias, targetArtistId = artist, type = "aliasOf" });
    }

    private static Task<Guid> CreateTrackAsync(HttpClient client, string title, int durationSeconds, params Guid[] mainArtists)
    {
        return CreateAsync(client, "/api/tracks", new
        {
            title,
            durationSeconds,
            credits = mainArtists.Select(artistId => new { artistId, role = "mainArtist" })
        });
    }

    private static Task<Guid> CreateRemixAsync(HttpClient client, string title, int durationSeconds, Guid mainArtist, Guid remixer)
    {
        return CreateAsync(client, "/api/tracks", new
        {
            title,
            durationSeconds,
            credits = new[] { new { artistId = mainArtist, role = "mainArtist" }, new { artistId = remixer, role = "remixer" } }
        });
    }

    private static Task<Guid> CreateReleaseAsync(HttpClient client, string title, Guid artistId, Guid trackId, int position)
    {
        return CreateAsync(client, "/api/releases", new
        {
            title,
            type = "album",
            notOnLabel = true,
            artistCredits = new[] { new { artistId, role = "mainArtist" } },
            tracklist = new[] { new { trackId, position } }
        });
    }

    private static async Task UpdateTrackAsync(HttpClient client, Guid trackId, string title, bool hasNoTitle)
    {
        using HttpResponseMessage response = await client.PutAsJsonAsync($"/api/tracks/{trackId}", new { title, hasNoTitle });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private static async Task<HttpClient> CreateOtherUserAsync(ApiTestHost host, HttpClient admin)
    {
        using HttpResponseMessage created = await admin.PostAsJsonAsync(
            "/api/admin/users",
            new { email = "collector@example.com", password = "Password1!", isAdmin = false });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        HttpClient other = host.CreateClient();
        using HttpResponseMessage login = await other.PostAsJsonAsync(
            "/api/auth/login",
            new { email = "collector@example.com", password = "Password1!" });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        return other;
    }

    private static async Task<Guid> CreateAsync(HttpClient client, string path, object body)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync(path, body);
        using JsonDocument document = await ReadJsonAsync(response);
        Assert.True(response.StatusCode == HttpStatusCode.Created, document.RootElement.GetRawText());
        return document.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<JsonDocument> GetJsonAsync(HttpClient client, string path)
    {
        using HttpResponseMessage response = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await ReadJsonAsync(response);
    }

    private static async Task<JsonDocument> ReadJsonAsync(HttpResponseMessage response)
    {
        return await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
    }
}
