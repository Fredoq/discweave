using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace DiscWeave.Api.Tests;

public sealed partial class ReviewWorkbenchEndpointTests
{
    [Fact(DisplayName = "A credited remix is offered a stack instead of being a duplicate of its original")]
    public async Task A_credited_remix_is_offered_a_stack_instead_of_being_a_duplicate_of_its_original()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid original = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"]);
        Guid remix = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"], "Pangaea");

        Assert.Empty(await ReviewItemsAsync(client, "duplicateCandidates"));
        JsonElement item = Assert.Single(await ReviewItemsAsync(client, "relationGaps"));
        Assert.Equal("remixWithoutStack", item.GetProperty("subtype").GetString());
        Assert.Equal("actionable", item.GetProperty("focus").GetString());
        Assert.Equal([remix, original], TargetIds(item));
        Assert.Equal("Remixer: Pangaea", item.GetProperty("targets")[0].GetProperty("subtitle").GetString());
        JsonElement review = item.GetProperty("stackReview");
        Assert.Equal(remix, review.GetProperty("sourceTrackId").GetGuid());
        Assert.Equal(original, review.GetProperty("suggestedOriginalTrackId").GetGuid());
        Assert.Equal("remixOf", review.GetProperty("suggestedRelationTypeCode").GetString());
        Assert.Equal(["remixOf", "versionOf"], review.GetProperty("relationTypes").EnumerateArray()
            .Select(type => type.GetProperty("code").GetString()).Order());
        Assert.False(StackRoot(item, original).GetProperty("hasMembers").GetBoolean());

        await AddToStackAsync(client, remix, original, "remixOf", markTargetAsOriginal: true);

        Assert.Empty(await ReviewItemsAsync(client, "duplicateCandidates"));
        Assert.Empty(await ReviewItemsAsync(client, "relationGaps"));
    }

    [Fact(DisplayName = "Two originals and a remix give both a duplicate and a stack signal")]
    public async Task Two_originals_and_a_remix_give_both_a_duplicate_and_a_stack_signal()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid first = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"]);
        Guid second = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"]);
        Guid remix = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"], "Pangaea");

        JsonElement duplicate = Assert.Single(await ReviewItemsAsync(client, "duplicateCandidates"));
        Assert.Equal(new[] { first, second }.Order(), TargetIds(duplicate).Order());
        JsonElement duplicateReview = duplicate.GetProperty("stackReview");
        Assert.Equal(JsonValueKind.Null, duplicateReview.GetProperty("sourceTrackId").ValueKind);
        Assert.All(duplicateReview.GetProperty("tracks").EnumerateArray(), track => Assert.True(track.GetProperty("canJoinStack").GetBoolean()));
        JsonElement stack = Assert.Single(await ReviewItemsAsync(client, "relationGaps"));
        Assert.Equal(remix, stack.GetProperty("stackReview").GetProperty("sourceTrackId").GetGuid());
        Assert.Equal(JsonValueKind.Null, stack.GetProperty("stackReview").GetProperty("suggestedOriginalTrackId").ValueKind);
    }

    [Fact(DisplayName = "Remixes by one remixer stay duplicate candidates and remixes without an original give no stack signal")]
    public async Task Remixes_by_one_remixer_stay_duplicate_candidates()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid first = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"], "Pangaea");
        Guid second = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"], "Pangaea");
        _ = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"], "Objekt");

        JsonElement duplicate = Assert.Single(await ReviewItemsAsync(client, "duplicateCandidates"));
        Assert.Equal(new[] { first, second }.Order(), TargetIds(duplicate).Order());
        Assert.Empty(await ReviewItemsAsync(client, "relationGaps"));
    }

    [Fact(DisplayName = "One shared main artist is enough for a stack signal but not for a duplicate")]
    public async Task One_shared_main_artist_is_enough_for_a_stack_signal_but_not_for_a_duplicate()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid original = await CreateCreditedTrackAsync(client, "Shared", ["First Artist"]);
        Guid remix = await CreateCreditedTrackAsync(client, "Shared", ["First Artist", "Second Artist"], "Remixer");
        Guid edit = await CreateCreditedTrackAsync(client, "Shared (Radio Edit)", ["First Artist", "Second Artist"]);
        _ = await CreateCreditedTrackAsync(client, "Shared (Club Mix)", ["Second Artist"]);
        _ = await CreateCreditedTrackAsync(client, "Shared (Original Mix)", ["First Artist"]);

        Assert.Empty(await ReviewItemsAsync(client, "duplicateCandidates"));
        JsonElement[] items = await ReviewItemsAsync(client, "relationGaps");
        Assert.Equal(new[] { remix, edit }.Order(), items.Select(item => item.GetProperty("stackReview").GetProperty("sourceTrackId").GetGuid()).Order());
        Assert.All(items, item => Assert.Equal(original, item.GetProperty("stackReview").GetProperty("suggestedOriginalTrackId").GetGuid()));
    }

    [Fact(DisplayName = "An original inside a stack leads to the root of that stack and stacked tracks give no signal")]
    public async Task An_original_inside_a_stack_leads_to_the_root_of_that_stack()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid root = await CreateCreditedTrackAsync(client, "First Recording", ["Jon Hopkins"]);
        Guid original = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"]);
        await AddToStackAsync(client, original, root, "versionOf", markTargetAsOriginal: true);
        Guid remix = await CreateCreditedTrackAsync(client, "Collider", ["Jon Hopkins"], "Pangaea");

        JsonElement item = Assert.Single(await ReviewItemsAsync(client, "relationGaps"));
        JsonElement stackRoot = StackRoot(item, original);
        Assert.Equal(root, stackRoot.GetProperty("trackId").GetGuid());
        Assert.Equal("First Recording", stackRoot.GetProperty("title").GetString());
        Assert.True(stackRoot.GetProperty("isOriginal").GetBoolean());
        Assert.True(stackRoot.GetProperty("hasMembers").GetBoolean());

        await AddToStackAsync(client, remix, root, "remixOf", markTargetAsOriginal: false);
        Assert.Empty(await ReviewItemsAsync(client, "relationGaps"));
    }

    [Fact(DisplayName = "A version with its own stack is offered with the members that move with it")]
    public async Task A_version_with_its_own_stack_is_offered_with_the_members_that_move_with_it()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid original = await CreateCreditedTrackAsync(client, "Feel So Close", ["Calvin Harris"]);
        Guid extended = await CreateCreditedTrackAsync(client, "Feel So Close (Extended Mix)", ["Calvin Harris"]);
        Guid remix = await CreateCreditedTrackAsync(client, "Feel So Close", ["Calvin Harris"], "Benny Benassi");
        await AddToStackAsync(client, remix, extended, "remixOf", markTargetAsOriginal: true);

        JsonElement item = Assert.Single(await ReviewItemsAsync(client, "relationGaps"));
        JsonElement review = item.GetProperty("stackReview");
        Assert.Equal(extended, review.GetProperty("sourceTrackId").GetGuid());
        Assert.Equal(original, review.GetProperty("suggestedOriginalTrackId").GetGuid());
        JsonElement member = Assert.Single(review.GetProperty("sourceMembers").EnumerateArray());
        Assert.Equal(remix, member.GetProperty("trackId").GetGuid());
        Assert.Equal("remixOf", member.GetProperty("relationTypeCode").GetString());
        Assert.Equal("Benny Benassi", member.GetProperty("remixers").GetString());

        using JsonDocument moved = await SendJsonAsync(client.PostAsJsonAsync(
            "/api/track-relations/stack/move",
            new
            {
                sourceTrackId = extended,
                targetTrackId = original,
                type = "versionOf",
                markTargetAsOriginal = true,
                memberTrackIds = new[] { remix }
            }), HttpStatusCode.OK);

        Assert.Empty(await ReviewItemsAsync(client, "relationGaps"));
        Assert.Empty(await ReviewItemsAsync(client, "duplicateCandidates"));
    }

    [Fact(DisplayName = "Directly stacked tracks are not duplicates of each other but stay comparable with other copies")]
    public async Task Directly_stacked_tracks_are_not_duplicates_of_each_other()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid original = await CreateCreditedTrackAsync(client, "Live Song", ["Artist"]);
        Guid version = await CreateCreditedTrackAsync(client, "Live Song", ["Artist"]);
        _ = Assert.Single(await ReviewItemsAsync(client, "duplicateCandidates"));

        await AddToStackAsync(client, version, original, "versionOf", markTargetAsOriginal: true);
        Assert.Empty(await ReviewItemsAsync(client, "duplicateCandidates"));

        Guid copy = await CreateCreditedTrackAsync(client, "Live Song", ["Artist"]);
        JsonElement item = Assert.Single(await ReviewItemsAsync(client, "duplicateCandidates"));
        Assert.Equal(new[] { original, version, copy }.Order(), TargetIds(item).Order());
        Assert.Equal(
            [copy],
            item.GetProperty("stackReview").GetProperty("tracks").EnumerateArray()
                .Where(track => track.GetProperty("canJoinStack").GetBoolean())
                .Select(track => track.GetProperty("trackId").GetGuid()));
    }

    [Fact(DisplayName = "An untitled remix lists the originals without preselecting one from another release")]
    public async Task An_untitled_remix_lists_the_originals_without_preselecting_one()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid original = await CreateCreditedTrackAsync(client, "Untitled", ["Artist"]);
        _ = await CreateCreditedTrackAsync(client, "Untitled", ["Artist"], "Siriusmo");

        JsonElement item = Assert.Single(await ReviewItemsAsync(client, "relationGaps"));
        Assert.Contains(original, TargetIds(item));
        Assert.Equal(JsonValueKind.Null, item.GetProperty("stackReview").GetProperty("suggestedOriginalTrackId").ValueKind);
    }

    [Fact(DisplayName = "Tracks without a title are never duplicate candidates")]
    public async Task Tracks_without_a_title_are_never_duplicate_candidates()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        foreach (string title in new[] { "Untitled", "Untitled", "[untitled]", "Untitled (Dub)", "Untitled (Dub)" })
        {
            _ = await CreateCreditedTrackAsync(client, title, ["Kassem Mosse"]);
        }

        Assert.Empty(await ReviewItemsAsync(client, "duplicateCandidates"));

        Guid first = await CreateCreditedTrackAsync(client, "Untitled 1", ["Kassem Mosse"]);
        Guid second = await CreateCreditedTrackAsync(client, "Untitled 1", ["Kassem Mosse"]);

        JsonElement duplicate = Assert.Single(await ReviewItemsAsync(client, "duplicateCandidates"));
        Assert.Equal(new[] { first, second }.Order(), TargetIds(duplicate).Order());
    }

    [Fact(DisplayName = "Marking tracks as having no title closes their open duplicate issue")]
    public async Task Marking_tracks_as_having_no_title_closes_their_open_duplicate_issue()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid[] tracks =
        [
            await CreateCreditedTrackAsync(client, "No Name", ["Kassem Mosse"]),
            await CreateCreditedTrackAsync(client, "No Name", ["Kassem Mosse"])
        ];
        _ = Assert.Single(await ReviewItemsAsync(client, "duplicateCandidates"));

        object[] credits = [new { name = "Kassem Mosse", role = "mainArtist" }];
        foreach (Guid track in tracks)
        {
            using JsonDocument marked = await SendJsonAsync(
                client.PutAsJsonAsync($"/api/tracks/{track}", new { title = "No Name", hasNoTitle = true, credits }),
                HttpStatusCode.OK);
        }

        Assert.Empty(await ReviewItemsAsync(client, "duplicateCandidates"));
    }

    private static async Task<JsonElement[]> ReviewItemsAsync(HttpClient client, string category)
    {
        using JsonDocument list = await GetJsonAsync(client, $"/api/review-workbench/items?category={category}&limit=100", HttpStatusCode.OK);
        return [.. list.RootElement.Clone().GetProperty("items").EnumerateArray()];
    }

    private static JsonElement StackRoot(JsonElement item, Guid trackId)
    {
        return item.GetProperty("stackReview").GetProperty("tracks").EnumerateArray()
            .Single(track => track.GetProperty("trackId").GetGuid() == trackId).GetProperty("root");
    }

    private static async Task AddToStackAsync(HttpClient client, Guid source, Guid target, string type, bool markTargetAsOriginal)
    {
        using JsonDocument relation = await SendJsonAsync(client.PostAsJsonAsync(
            "/api/track-relations/stack",
            new { sourceTrackId = source, targetTrackId = target, type, markTargetAsOriginal }), HttpStatusCode.Created);
    }

    private static async Task<Guid> CreateCreditedTrackAsync(HttpClient client, string title, string[] mainArtists, string? remixer = null)
    {
        object[] credits =
        [
            .. mainArtists.Select(name => new { name, role = "mainArtist" }),
            .. remixer is null ? Array.Empty<object>() : [new { name = remixer, role = "remixer" }]
        ];
        using JsonDocument track = await SendJsonAsync(client.PostAsJsonAsync("/api/tracks", new { title, credits }), HttpStatusCode.Created);
        return track.RootElement.GetProperty("id").GetGuid();
    }
}
