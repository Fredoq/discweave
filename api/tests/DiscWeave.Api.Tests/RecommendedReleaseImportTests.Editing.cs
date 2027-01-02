using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using DiscWeave.Application.ExternalMetadata;

namespace DiscWeave.Api.Tests;

public sealed partial class RecommendedReleaseImportTests
{
    [Fact]
    public async Task Recommended_compilation_prefills_the_editor_and_confirms_edits_links_and_skips()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Compilation()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        string existingTrackId = await CreateTrackAsync(client, "Creeper", "Benjamin Damage");

        JsonObject session = await CreateDraftAsync(client);
        JsonObject draft = session["drafts"]![0]!.AsObject();
        JsonArray tracks = draft["tracks"]!.AsArray();
        Assert.True(draft["isVariousArtists"]!.GetValue<bool>());
        Assert.Equal("digital", draft["collectionItemIntent"]!["medium"]!["kind"]!.GetValue<string>());
        Assert.Equal(existingTrackId, tracks[0]!["trackSuggestions"]![0]!["id"]!.GetValue<string>());
        Assert.NotNull(tracks[0]!["artistCredits"]![0]!["artistId"]);
        Assert.Equal("remixer", tracks[1]!["artistCredits"]![1]!["role"]!.GetValue<string>());

        draft["title"] = "My own title";
        tracks[0]!["trackMode"] = "link";
        tracks[0]!["selectedTrackId"] = existingTrackId;
        tracks[2]!["isSkipped"] = true;
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        using HttpResponseMessage preflight = await client.PostAsJsonAsync($"{route}/confirmation-preflight", draft);
        string plan = await preflight.Content.ReadAsStringAsync();
        Assert.True(preflight.IsSuccessStatusCode, plan);
        Assert.True(JsonNode.Parse(plan)!["canConfirm"]!.GetValue<bool>(), plan);
        Assert.Contains("Add release to Wanted", plan);
        using HttpResponseMessage save = await client.PutAsJsonAsync(route, draft);
        Assert.True(save.IsSuccessStatusCode, await save.Content.ReadAsStringAsync());
        using HttpResponseMessage confirm = await client.PostAsync($"{route}/confirm", null);
        Assert.True(confirm.IsSuccessStatusCode, await confirm.Content.ReadAsStringAsync());

        (int releases, int trackCount, int wanted, int _, bool _, int _, int _) = await host.GetExternalCatalogStateAsync();
        Assert.Equal((1, 2, 1), (releases, trackCount, wanted));
        JsonNode list = JsonNode.Parse(await client.GetStringAsync("/api/releases"))!;
        Assert.Equal("My own title", list["items"]![0]!["title"]!.GetValue<string>());
        JsonNode artists = JsonNode.Parse(await client.GetStringAsync("/api/artists"))!;
        Assert.Equal(["Benjamin Damage", "Phon.o", "Shed"],
            artists["items"]!.AsArray().Select(artist => artist!["name"]!.GetValue<string>()).Order());
    }

    [Fact]
    public async Task Recommended_release_medium_stays_open_when_the_release_mixes_media()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider(formats: ["Vinyl", "CD"])));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        JsonObject session = await CreateDraftAsync(client);
        Assert.Null(session["drafts"]![0]!["collectionItemIntent"]!["medium"]);
    }

    [Fact]
    public async Task Recommended_release_accepts_a_cover()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider()));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        JsonObject session = await CreateDraftAsync(client);
        string route = $"/api/imports/{session["id"]}/drafts/{session["drafts"]![0]!["id"]}";
        using var file = new ByteArrayContent(Convert.FromBase64String(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII="));
        file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        using var form = new MultipartFormDataContent { { file, "file", "cover.png" } };
        using HttpResponseMessage upload = await client.PostAsync($"{route}/cover-artwork", form);
        string cover = await upload.Content.ReadAsStringAsync();
        Assert.True(upload.IsSuccessStatusCode, cover);
        JsonObject draft = session["drafts"]![0]!.AsObject();
        draft["externalReviewRevision"] = JsonNode.Parse(cover)!["externalReviewRevision"]!.DeepClone();
        draft["title"] = "Edited around the cover";
        using HttpResponseMessage save = await client.PutAsJsonAsync(route, draft);
        Assert.True(save.IsSuccessStatusCode, await save.Content.ReadAsStringAsync());
        using HttpResponseMessage confirm = await client.PostAsync($"{route}/confirm", null);
        Assert.Equal(HttpStatusCode.OK, confirm.StatusCode);
        string releases = await client.GetStringAsync("/api/releases");
        Assert.NotNull(JsonNode.Parse(releases)!["items"]![0]!["coverImage"]);
    }

    [Fact]
    public async Task Recommended_album_keeps_its_artist_when_some_tracks_have_other_artists()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider(formats: ["File"],
                artists: ["Shed"], artistReferences: [new ExternalMetadataArtistReference("Shed", ArtistSource("14"))],
                tracklist:
                [
                    new ExternalMetadataReleaseTrack("Own", "1", null, [], null, null),
                    new ExternalMetadataReleaseTrack("With a guest", "2", null, ["Shed", "Phon.o"], null, null,
                        [new ExternalMetadataArtistReference("Shed", ArtistSource("14")),
                            new ExternalMetadataArtistReference("Phon.o", ArtistSource("12"))]),
                    Track("By a namesake", "3", "Shed", "15")
                ])));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        JsonObject draft = (await CreateDraftAsync(client))["drafts"]![0]!.AsObject();

        Assert.False(draft["isVariousArtists"]!.GetValue<bool>());
        Assert.Equal(["Shed"], Names(draft));
        Assert.Equal([true, true, false],
            draft["tracks"]!.AsArray().Select(track => track!["inheritReleaseArtistCredits"]!.GetValue<bool>()));
        Assert.Empty(Names(draft["tracks"]![0]!));
        Assert.Equal(["Phon.o"], Names(draft["tracks"]![1]!));
        Assert.Equal(["Shed"], Names(draft["tracks"]![2]!));

        static string[] Names(JsonNode node)
        {
            return [.. node["artistCredits"]!.AsArray().Select(credit => credit!["name"]!.GetValue<string>())];
        }
    }

    [Theory]
    [InlineData("Shed", false)]
    [InlineData("Various", true)]
    public async Task Recommended_release_remixer_does_not_count_as_its_main_artist(string artist, bool isVariousArtists)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider(formats: ["File"],
                artists: [artist],
                tracklist: [Track("Own", "1", "Shed", "14"), Track("Other (Phon.o Remix)", "2", "Shed", "14")],
                credits:
                [
                    new ExternalMetadataReleaseCredit("Phon.o", "Remix", null, null, ArtistSource("12")),
                    new ExternalMetadataReleaseCredit("Cosmin TRG", "Remix", null, null, ArtistSource("13"))
                ])));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        JsonObject draft = (await CreateDraftAsync(client))["drafts"]![0]!.AsObject();

        Assert.Equal(isVariousArtists, draft["isVariousArtists"]!.GetValue<bool>());
        Assert.Equal(isVariousArtists ? [] : ["Shed mainArtist", "Cosmin TRG remixer"], Credits(draft));
        Assert.All(draft["tracks"]!.AsArray(), track =>
            Assert.Equal(!isVariousArtists, track!["inheritReleaseArtistCredits"]!.GetValue<bool>()));
        Assert.Contains("Phon.o remixer", Credits(draft["tracks"]![1]!));
        Assert.DoesNotContain("Phon.o remixer", Credits(draft["tracks"]![0]!));

        static string[] Credits(JsonNode node)
        {
            return [.. node["artistCredits"]!.AsArray().Select(credit => $"{credit!["name"]} {credit["role"]}")];
        }
    }

    private static async Task<string> CreateTrackAsync(HttpClient client, string title, string artist)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/tracks", new
        {
            title,
            credits = new[] { new { name = artist, role = "mainArtist" } }
        });
        string payload = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.Created, payload);
        return JsonNode.Parse(payload)!["id"]!.GetValue<string>();
    }

    private static FakeExternalMetadataProvider Compilation()
    {
        return Provider(artists: ["Various"], formats: ["File"],
            tracklist:
            [
                Track("Creeper", "1", "Benjamin Damage", "11"),
                Track("Izolat (Shed Remix)", "2", "Phon.o", "12"),
                Track("Linux", "3", "Cosmin TRG", "13")
            ],
            credits:
            [
                new ExternalMetadataReleaseCredit("Shed", "Remix", "Izolat (Shed Remix)", "2", ArtistSource("14"))
            ]);
    }

    private static ExternalMetadataReleaseTrack Track(string title, string position, string artist, string artistId)
    {
        return new ExternalMetadataReleaseTrack(title, position, null, [artist], null, null,
            [new ExternalMetadataArtistReference(artist, ArtistSource(artistId))]);
    }

    private static ExternalMetadataSource ArtistSource(string id)
    {
        return new ExternalMetadataSource("discogs", "artist", id, $"https://www.discogs.com/artist/{id}", "Discogs");
    }
}
