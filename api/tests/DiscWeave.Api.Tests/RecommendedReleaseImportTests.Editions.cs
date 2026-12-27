using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using DiscWeave.Application.ExternalMetadata;

namespace DiscWeave.Api.Tests;

public sealed partial class RecommendedReleaseImportTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Recommended_release_blocks_known_other_edition_but_keeps_a_distinct_recording(bool remix)
    {
        FakeExternalMetadataProvider provider = Provider(relatedSources:
            [new ExternalMetadataSource("discogs", "master", "99", "https://www.discogs.com/master/99", "Discogs")]);
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, provider));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        JsonObject session = await CreateDraftAsync(client);
        JsonObject draft = session["drafts"]![0]!.AsObject();
        draft["collectionItemIntent"] = new JsonObject
        {
            ["kind"] = "newWanted",
            ["medium"] = new JsonObject { ["kind"] = "digital" }
        };
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        using HttpResponseMessage save = await client.PutAsJsonAsync(route, draft);
        Assert.True(save.IsSuccessStatusCode);
        await host.SeedRecommendedMasterEditionAsync(remix);
        using HttpResponseMessage response = await client.PostAsync($"{route}/confirm", null);
        Assert.Equal(remix ? HttpStatusCode.OK : HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Recommended_release_compares_editions_without_skipped_tracks(bool skipsRemix)
    {
        FakeExternalMetadataProvider provider = Provider(formats: ["File"],
            tracklist: [Track("A recording", "1", "A test artist", "11"), Track("A recording (Club Remix)", "2", "A test artist", "11")],
            relatedSources: [new ExternalMetadataSource("discogs", "master", "99", "https://www.discogs.com/master/99", "Discogs")]);
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, provider));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        JsonObject session = await CreateDraftAsync(client);
        JsonObject draft = session["drafts"]![0]!.AsObject();
        draft["tracks"]![1]!["isSkipped"] = skipsRemix;
        string route = $"/api/imports/{session["id"]}/drafts/{draft["id"]}";
        await host.SeedRecommendedMasterEditionAsync(false);

        using HttpResponseMessage preflight = await client.PostAsJsonAsync($"{route}/confirmation-preflight", draft);
        JsonNode plan = JsonNode.Parse(await preflight.Content.ReadAsStringAsync())!;
        Assert.Equal(!skipsRemix, plan["canConfirm"]!.GetValue<bool>());
        using HttpResponseMessage save = await client.PutAsJsonAsync(route, draft);
        Assert.True(save.IsSuccessStatusCode);
        using HttpResponseMessage confirm = await client.PostAsync($"{route}/confirm", null);
        Assert.Equal(skipsRemix ? HttpStatusCode.BadRequest : HttpStatusCode.OK, confirm.StatusCode);
    }

    [Fact]
    public async Task Recommended_release_is_blocked_when_renaming_a_linked_track_makes_editions_equal()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite,
            services => FakeExternalMetadataProvider.Register(services, Provider(formats: ["File"], relatedSources:
                [new ExternalMetadataSource("discogs", "master", "99", "https://www.discogs.com/master/99", "Discogs")])));
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        string trackId = await CreateTrackAsync(client, "A recording (Remix)", "A test artist");
        await host.SeedRecommendedMasterEditionAsync(true, trackId);
        JsonObject session = await CreateDraftAsync(client);
        JsonObject draft = session["drafts"]![0]!.AsObject();
        draft["tracks"]![0]!["trackMode"] = "link";
        draft["tracks"]![0]!["selectedTrackId"] = trackId;

        JsonNode plan = await PostAsync(client, $"/api/imports/{session["id"]}/drafts/{draft["id"]}/confirmation-preflight", draft);

        Assert.Contains("import.recommended_release_already_cataloged", plan["blockingErrors"]!.ToJsonString());
    }
}
