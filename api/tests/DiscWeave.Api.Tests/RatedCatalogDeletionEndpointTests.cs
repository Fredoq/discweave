using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.Ratings;
using DiscWeave.Domain.SharedKernel.Ids;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Tests;

public sealed class RatedCatalogDeletionEndpointTests(SqliteFixture sqlite) : IClassFixture<SqliteFixture>
{
    [Theory(DisplayName = "Deleting a rated release removes its ratings and the ratings of the tracks it removes")]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task Deleting_a_rated_release_removes_its_ratings_and_the_ratings_of_the_tracks_it_removes(
        bool rateRelease,
        bool rateTrack)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid criterionId = await OverallCriterionIdAsync(client);
        (Guid releaseId, Guid trackId) = await CreateReleaseAsync(client, "Chrome Split");
        if (rateRelease)
        {
            await RateAsync(client, "release", releaseId, criterionId);
        }

        if (rateTrack)
        {
            await RateAsync(client, "track", trackId, criterionId);
        }

        using HttpResponseMessage response = await DeleteAsync(client, "release", releaseId);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        using HttpResponseMessage releaseResponse = await client.GetAsync($"/api/releases/{releaseId}");
        using HttpResponseMessage trackResponse = await client.GetAsync($"/api/tracks/{trackId}");
        Assert.Equal(HttpStatusCode.NotFound, releaseResponse.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, trackResponse.StatusCode);
        Assert.Empty(await RatedTargetIdsAsync(host));
    }

    [Fact(DisplayName = "Deleting a release keeps the ratings of other releases and of shared tracks")]
    public async Task Deleting_a_release_keeps_the_ratings_of_other_releases_and_of_shared_tracks()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid criterionId = await OverallCriterionIdAsync(client);
        (Guid releaseId, Guid trackId) = await CreateReleaseAsync(client, "Chrome Split");
        (Guid otherReleaseId, _) = await CreateReleaseAsync(client, "Chrome Compilation", trackId);
        await RateAsync(client, "release", releaseId, criterionId);
        await RateAsync(client, "release", otherReleaseId, criterionId);
        await RateAsync(client, "track", trackId, criterionId);

        using HttpResponseMessage response = await DeleteAsync(client, "release", releaseId);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(new[] { otherReleaseId, trackId }.Order(), (await RatedTargetIdsAsync(host)).Order());
    }

    [Fact(DisplayName = "Deleting a release that an import draft still uses returns a conflict and changes nothing")]
    public async Task Deleting_a_release_that_an_import_draft_still_uses_returns_a_conflict_and_changes_nothing()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid criterionId = await OverallCriterionIdAsync(client);
        (Guid releaseId, _) = await CreateReleaseAsync(client, "Chrome Split");
        await RateAsync(client, "release", releaseId, criterionId);
        await SeedImportDraftForReleaseAsync(host, releaseId);

        using HttpResponseMessage response = await DeleteAsync(client, "release", releaseId);

        await AssertConflictAsync(response, "release.delete_conflict");
        using HttpResponseMessage releaseResponse = await client.GetAsync($"/api/releases/{releaseId}");
        Assert.Equal(HttpStatusCode.OK, releaseResponse.StatusCode);
        Assert.Equal(releaseId, Assert.Single(await RatedTargetIdsAsync(host)));
    }

    [Fact(DisplayName = "Deleting a rated track on one release removes the track and its ratings")]
    public async Task Deleting_a_rated_track_on_one_release_removes_the_track_and_its_ratings()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid criterionId = await OverallCriterionIdAsync(client);
        (Guid releaseId, Guid trackId) = await CreateReleaseAsync(client, "Chrome Split");
        await RateAsync(client, "release", releaseId, criterionId);
        await RateAsync(client, "track", trackId, criterionId);

        using HttpResponseMessage response = await DeleteAsync(client, "track", trackId);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        using HttpResponseMessage trackResponse = await client.GetAsync($"/api/tracks/{trackId}");
        Assert.Equal(HttpStatusCode.NotFound, trackResponse.StatusCode);
        Assert.Equal(releaseId, Assert.Single(await RatedTargetIdsAsync(host)));
    }

    [Fact(DisplayName = "Deleting a track that is on several releases returns a conflict and changes nothing")]
    public async Task Deleting_a_track_that_is_on_several_releases_returns_a_conflict_and_changes_nothing()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        (Guid releaseId, Guid trackId) = await CreateReleaseAsync(client, "Chrome Split");
        (Guid otherReleaseId, _) = await CreateReleaseAsync(client, "Chrome Compilation", trackId);
        await RateAsync(client, "track", trackId, await OverallCriterionIdAsync(client));

        using HttpResponseMessage response = await DeleteAsync(client, "track", trackId);

        await AssertConflictAsync(response, "track.delete_shared");
        Assert.Equal(trackId, Assert.Single(await RatedTargetIdsAsync(host)));
        foreach (Guid id in new[] { releaseId, otherReleaseId })
        {
            JsonElement release = await client.GetFromJsonAsync<JsonElement>($"/api/releases/{id}");
            Assert.Equal(trackId, release.GetProperty("tracklist")[0].GetProperty("trackId").GetGuid());
        }
    }

    private static async Task<Guid> OverallCriterionIdAsync(HttpClient client)
    {
        JsonElement criteria = await client.GetFromJsonAsync<JsonElement>("/api/rating-criteria");

        return criteria.GetProperty("items").EnumerateArray()
            .Single(item => item.GetProperty("code").GetString() == "overall")
            .GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CreateArtistAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/artists", new { name = "Abstract Mutation", type = "person" });
        _ = response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    private static async Task<(Guid ReleaseId, Guid TrackId)> CreateReleaseAsync(HttpClient client, string title, Guid? trackId = null)
    {
        Guid artistId = await CreateArtistAsync(client);
        object[] artistCredits = [new { artistId, role = "mainArtist" }];
        using HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/releases",
            new
            {
                title,
                type = "unknown",
                isVariousArtists = false,
                artistCredits,
                labels = Array.Empty<object>(),
                notOnLabel = true,
                year = 2013,
                genres = Array.Empty<string>(),
                tags = Array.Empty<string>(),
                tracklist = new object[] { new { trackId, title = "Fake Keygen", position = 1, durationSeconds = 357, artistCredits } },
                ownedCopies = new object[] { new { status = "owned", medium = new { type = "digital" } } }
            });
        _ = response.EnsureSuccessStatusCode();
        JsonElement release = await response.Content.ReadFromJsonAsync<JsonElement>();

        return (release.GetProperty("id").GetGuid(), release.GetProperty("tracklist")[0].GetProperty("trackId").GetGuid());
    }

    private static async Task RateAsync(HttpClient client, string targetType, Guid targetId, Guid criterionId)
    {
        using HttpResponseMessage response = await client.PutAsJsonAsync($"/api/ratings/{targetType}/{targetId}/{criterionId}", new { value = 3 });
        _ = response.EnsureSuccessStatusCode();
    }

    private static async Task<HttpResponseMessage> DeleteAsync(HttpClient client, string resource, Guid id)
    {
        using HttpRequestMessage request = new(HttpMethod.Delete, $"/api/{resource}s/{id}");
        request.Headers.Add("X-DiscWeave-Confirm-Delete", $"{resource}:{id}");

        return await client.SendAsync(request);
    }

    private static async Task AssertConflictAsync(HttpResponseMessage response, string code)
    {
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        JsonElement error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(code, error.GetProperty("code").GetString());
    }

    private static async Task<Guid[]> RatedTargetIdsAsync(ApiTestHost host)
    {
        RatingValue[] ratings = await host.WithTrackMergeContextAsync(context => context.RatingValues.AsNoTracking().ToArrayAsync());

        return
        [
            .. ratings.Select(rating => rating.Target switch
            {
                ReleaseRatingTarget release => release.ReleaseId.Value,
                TrackRatingTarget track => track.TrackId.Value,
                _ => Guid.Empty
            })
        ];
    }

    private static async Task SeedImportDraftForReleaseAsync(ApiTestHost host, Guid releaseId)
    {
        _ = await host.WithTrackMergeContextAsync(async context =>
        {
            var session = ReleaseImportSession.CreateExternalMetadata(
                host.DefaultCollectionId,
                ReleaseImportSessionId.New(),
                "release-delete-test",
                new string('b', 64),
                DateTimeOffset.UnixEpoch);
            var draft = ReleaseImportDraft.CreateExternalMetadata(
                host.DefaultCollectionId,
                session.Id,
                ReleaseImportDraftId.New(),
                ReleaseImportLocalProvenanceSelection.Empty().WithRelease(new ReleaseId(releaseId)));
            context.AddRange(session, draft);

            return await context.SaveChangesAsync();
        });
    }
}
