using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using DiscWeave.Api.Features.Labels;

namespace DiscWeave.Api.Tests;

public sealed class LabelFollowingEndpointTests : IClassFixture<SqliteFixture>, IDisposable
{
    private readonly SqliteFixture _sqlite;
    private readonly string _directory = Path.Combine(Path.GetTempPath(), "discweave-followed-" + Guid.NewGuid());

    public LabelFollowingEndpointTests(SqliteFixture sqlite)
    {
        _sqlite = sqlite;
    }

    [Fact(DisplayName = "Following a label is remembered and can be undone")]
    public async Task Following_a_label_is_remembered_and_can_be_undone()
    {
        await using ApiTestHost host = await HostAsync();
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        LabelResponse first = await CreateLabelAsync(client, "50Weapons");
        LabelResponse second = await CreateLabelAsync(client, "Hessle Audio");

        Assert.Empty(await FollowedAsync(client));
        await FollowAsync(client, first.Id, true);
        await FollowAsync(client, first.Id, true);
        await FollowAsync(client, second.Id, true);
        Assert.Equal(new[] { first.Id, second.Id }.Order(), (await FollowedAsync(client)).Order());

        await FollowAsync(client, first.Id, false);
        Assert.Equal(second.Id, Assert.Single(await FollowedAsync(client)));
        Assert.Empty(Directory.GetFiles(_directory, "*.tmp"));
    }

    [Fact(DisplayName = "Following rejects unknown labels and incomplete requests")]
    public async Task Following_rejects_unknown_labels_and_incomplete_requests()
    {
        await using ApiTestHost host = await HostAsync();
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        LabelResponse label = await CreateLabelAsync(client, "50Weapons");

        using HttpResponseMessage unknown = await client.PutAsJsonAsync($"/api/labels/{Guid.NewGuid()}/following", new { isFollowed = true });
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        using HttpResponseMessage incomplete = await client.PutAsJsonAsync($"/api/labels/{label.Id}/following", new { });
        Assert.Equal(HttpStatusCode.BadRequest, incomplete.StatusCode);
        Assert.Empty(await FollowedAsync(client));
    }

    [Fact(DisplayName = "Followed labels survive JSON export and restore")]
    public async Task Followed_labels_survive_json_export_and_restore()
    {
        await using ApiTestHost host = await HostAsync();
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        LabelResponse followed = await CreateLabelAsync(client, "50Weapons");
        LabelResponse other = await CreateLabelAsync(client, "Hessle Audio");
        await FollowAsync(client, followed.Id, true);

        JsonObject snapshot = JsonNode.Parse(await client.GetStringAsync("/api/exports/json"))!.AsObject();
        Assert.Equal("50Weapons", Assert.Single(snapshot["followedLabels"]!.AsArray())!["name"]!.GetValue<string>());

        await FollowAsync(client, followed.Id, false);
        await DeleteLabelAsync(client, followed.Id);
        await DeleteLabelAsync(client, other.Id);
        await RestoreAsync(client, snapshot, HttpStatusCode.OK);

        Assert.Equal(followed.Id, Assert.Single(await FollowedAsync(client)));
    }

    [Fact(DisplayName = "Snapshots without followed labels still restore")]
    public async Task Snapshots_without_followed_labels_still_restore()
    {
        await using ApiTestHost host = await HostAsync();
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        LabelResponse label = await CreateLabelAsync(client, "50Weapons");
        JsonObject snapshot = JsonNode.Parse(await client.GetStringAsync("/api/exports/json"))!.AsObject();
        Assert.True(snapshot.Remove("followedLabels"));
        await DeleteLabelAsync(client, label.Id);

        await RestoreAsync(client, snapshot, HttpStatusCode.OK);

        Assert.Empty(await FollowedAsync(client));
    }

    [Fact(DisplayName = "Unreadable followed labels are reported and never overwritten")]
    public async Task Unreadable_followed_labels_are_reported_and_never_overwritten()
    {
        await using ApiTestHost host = await HostAsync();
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        LabelResponse label = await CreateLabelAsync(client, "50Weapons");
        await FollowAsync(client, label.Id, true);
        string path = Assert.Single(Directory.GetFiles(_directory));
        await File.WriteAllTextAsync(path, "broken");

        using HttpResponseMessage read = await client.GetAsync("/api/labels/followed");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, read.StatusCode);
        using HttpResponseMessage write = await client.PutAsJsonAsync($"/api/labels/{label.Id}/following", new { isFollowed = false });
        Assert.Equal(HttpStatusCode.ServiceUnavailable, write.StatusCode);
        using HttpResponseMessage export = await client.GetAsync("/api/exports/json");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, export.StatusCode);
        Assert.Equal("broken", await File.ReadAllTextAsync(path));
    }

    [Fact(DisplayName = "A restore that cannot save followed labels leaves the collection empty")]
    public async Task A_restore_that_cannot_save_followed_labels_leaves_the_collection_empty()
    {
        await using ApiTestHost host = await HostAsync();
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        LabelResponse label = await CreateLabelAsync(client, "50Weapons");
        await FollowAsync(client, label.Id, true);
        JsonObject snapshot = JsonNode.Parse(await client.GetStringAsync("/api/exports/json"))!.AsObject();
        await DeleteLabelAsync(client, label.Id);
        Directory.Delete(_directory, true);
        await File.WriteAllTextAsync(_directory, "not a directory");

        await RestoreAsync(client, snapshot, HttpStatusCode.ServiceUnavailable);
        File.Delete(_directory);
        await RestoreAsync(client, snapshot, HttpStatusCode.OK);

        Assert.Equal(label.Id, Assert.Single(await FollowedAsync(client)));
    }

    private Task<ApiTestHost> HostAsync()
    {
        return ApiTestHost.CreateAsync(_sqlite, new Dictionary<string, string?> { ["DiscWeave:FollowedLabelsDirectory"] = _directory });
    }

    private static async Task<LabelResponse> CreateLabelAsync(HttpClient client, string name)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/labels", new { name });
        _ = response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<LabelResponse>())!;
    }

    private static async Task FollowAsync(HttpClient client, Guid labelId, bool isFollowed)
    {
        using HttpResponseMessage response = await client.PutAsJsonAsync($"/api/labels/{labelId}/following", new { isFollowed });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(isFollowed, (await response.Content.ReadFromJsonAsync<LabelFollowingResponse>())!.IsFollowed);
    }

    private static async Task<IReadOnlyList<Guid>> FollowedAsync(HttpClient client)
    {
        return (await client.GetFromJsonAsync<FollowedLabelsResponse>("/api/labels/followed"))!.LabelIds;
    }

    private static async Task DeleteLabelAsync(HttpClient client, Guid labelId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, $"/api/labels/{labelId}");
        request.Headers.Add("X-DiscWeave-Confirm-Delete", $"label:{labelId}");
        using HttpResponseMessage response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    private static async Task RestoreAsync(HttpClient client, JsonObject snapshot, HttpStatusCode expected)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/exports/json/restore")
        {
            Content = new StringContent(snapshot.ToJsonString(), Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-DiscWeave-Confirm-Restore", "restore-empty-collection");
        using HttpResponseMessage response = await client.SendAsync(request);
        Assert.Equal(expected, response.StatusCode);
    }

    public void Dispose()
    {
        if (Directory.Exists(_directory))
        {
            Directory.Delete(_directory, true);
        }

        File.Delete(_directory);
    }
}
