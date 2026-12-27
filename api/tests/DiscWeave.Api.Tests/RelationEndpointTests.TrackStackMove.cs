using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace DiscWeave.Api.Tests;

public sealed partial class RelationEndpointTests
{
    [Fact(DisplayName = "Moving a stack puts its root and direct members under the target original")]
    public async Task Moving_a_stack_puts_its_root_and_direct_members_under_the_target_original()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid albumId = await CreateTrackAsync(client, "Bounce");
        Guid extendedId = await CreateOriginalTrackAsync(client, "Bounce (Extended Mix)");
        Guid remixId = await CreateTrackAsync(client, "Bounce (Club Remix)");
        Guid remixEditId = await CreateTrackAsync(client, "Bounce (Club Remix Edit)");
        _ = await PostStackRelationAsync(client, remixId, extendedId, "remixOf");
        _ = await CreateTrackRelationAsync(client, remixEditId, remixId, "versionOf");

        (HttpStatusCode status, JsonElement body) = await PostMoveStackAsync(
            client, extendedId, albumId, [remixId, remixEditId], markTargetAsOriginal: true);

        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal(extendedId, body.GetProperty("sourceTrackId").GetGuid());
        Assert.Equal(albumId, body.GetProperty("targetTrackId").GetGuid());
        Assert.True(await GetTrackIsOriginalAsync(client, albumId));
        Assert.False(await GetTrackIsOriginalAsync(client, extendedId));
        JsonElement stack = await SingleStackAsync(client);
        Assert.Equal(albumId, stack.GetProperty("originalTrackId").GetGuid());
        var members = stack.GetProperty("members").EnumerateArray().ToDictionary(
            member => member.GetProperty("trackId").GetGuid(),
            member => (member.GetProperty("relationType").GetString(), member.GetProperty("depth").GetInt32()));
        Assert.Equal(3, members.Count);
        Assert.Equal(("versionOf", 1), members[extendedId]);
        Assert.Equal(("remixOf", 1), members[remixId]);
        Assert.Equal(("versionOf", 2), members[remixEditId]);
    }

    [Fact(DisplayName = "Moving a stack is rejected without changes when it no longer matches the review")]
    public async Task Moving_a_stack_is_rejected_without_changes_when_it_no_longer_matches_the_review()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid albumId = await CreateOriginalTrackAsync(client, "Bounce");
        Guid extendedId = await CreateOriginalTrackAsync(client, "Bounce (Extended Mix)");
        Guid remixId = await CreateTrackAsync(client, "Bounce (Club Remix)");
        Guid unmarkedId = await CreateTrackAsync(client, "Bounce (Demo)");
        _ = await PostStackRelationAsync(client, remixId, extendedId);

        AssertStackError(
            await PostMoveStackAsync(client, extendedId, albumId, []),
            HttpStatusCode.Conflict, "track_relation.stack_source_changed");
        AssertStackError(
            await PostMoveStackAsync(client, remixId, albumId, []),
            HttpStatusCode.Conflict, "track_relation.stack_source_not_root");
        AssertStackError(
            await PostMoveStackAsync(client, albumId, remixId, [], markTargetAsOriginal: true),
            HttpStatusCode.Conflict, "track_relation.stack_target_not_standalone");
        AssertStackError(
            await PostMoveStackAsync(client, extendedId, remixId, [remixId]),
            HttpStatusCode.Conflict, "track_relation.stack_cycle");
        AssertStackError(
            await PostMoveStackAsync(client, extendedId, unmarkedId, [remixId]),
            HttpStatusCode.Conflict, "track_relation.stack_target_not_original");
        AssertStackError(
            await PostMoveStackAsync(client, extendedId, extendedId, [remixId]),
            HttpStatusCode.BadRequest, "track_relation.stack_self_relation");
        Assert.True(await GetTrackIsOriginalAsync(client, extendedId));
        Assert.Equal(1, await GetTrackRelationTotalAsync(client));
    }

    [Fact(DisplayName = "Moving a stack from another collection is not found")]
    public async Task Moving_a_stack_from_another_collection_is_not_found()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        (HttpClient adminClient, HttpClient userClient) = await CreateStackRelationClientsAsync(host);
        Guid foreignId = await CreateOriginalTrackAsync(adminClient, "Bounce");
        Guid ownId = await CreateOriginalTrackAsync(userClient, "Bounce (Extended Mix)");

        (HttpStatusCode, JsonElement) result = await PostMoveStackAsync(userClient, ownId, foreignId, []);

        AssertStackError(result, HttpStatusCode.NotFound, "track_relation.track_conflict");
    }

    private static async Task<(HttpStatusCode Status, JsonElement Body)> PostMoveStackAsync(
        HttpClient client,
        Guid sourceTrackId,
        Guid targetTrackId,
        Guid[] memberTrackIds,
        bool markTargetAsOriginal = false)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/track-relations/stack/move",
            new { sourceTrackId, targetTrackId, type = "versionOf", markTargetAsOriginal, memberTrackIds });
        using JsonDocument document = await ReadJsonAsync(response);
        return (response.StatusCode, document.RootElement.Clone());
    }
}
