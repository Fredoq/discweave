using System.Text.Json;
using System.Text.Json.Nodes;

namespace DiscWeave.Api.Tests;

public sealed partial class DesktopImportTrackMatchTests(SqliteFixture sqlite) : IClassFixture<SqliteFixture>
{
    [Fact(DisplayName = "Import offers exact matches first and never tracks without a shared main artist")]
    public async Task Import_offers_exact_matches_first_and_never_tracks_without_a_shared_main_artist()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid calvin = await CreateArtistAsync(client, "Calvin Harris");
        Guid example = await CreateArtistAsync(client, "Example");
        Guid other = await CreateArtistAsync(client, "Other Artist");
        Guid variant = await CreateTrackAsync(client, "We'll Be Coming Back (Original Mix)", 210, calvin);
        Guid oneShared = await CreateTrackAsync(client, "We'll Be Coming Back", 210, calvin, example);
        Guid exact = await CreateTrackAsync(client, "WE'LL BE COMING BACK", 300, calvin);
        _ = await CreateTrackAsync(client, "We'll Be Coming Back", 210, other);
        _ = await CreateTrackAsync(client, "We'll Be Coming Back", 210);
        _ = await CreateTrackAsync(client, "We'll Be Coming Back (Michael Woods Remix)", 210, calvin);
        _ = await CreateTrackAsync(client, "Coming Back", 210, calvin);
        _ = await CreateReleaseAsync(client, "18 Months", calvin, exact, position: 5);

        JsonElement[] matches = await ScanMatchesAsync(client, "We’ll Be Coming Back", "Calvin Harris", 210);

        Assert.Equal([exact, oneShared, variant], matches.Select(match => match.GetProperty("id").GetGuid()));
        Assert.Equal(["exact", "possible", "possible"], matches.Select(match => match.GetProperty("match").GetString()));
        Assert.Equal(["titleAndArtists", "sharedArtist", "titleVariant"], matches.Select(match => match.GetProperty("reason").GetString()));
        Assert.Equal("Calvin Harris", Assert.Single(matches[0].GetProperty("artists").EnumerateArray()).GetString());
        Assert.Equal(300, matches[0].GetProperty("durationSeconds").GetInt32());
        Assert.Equal("18 Months", matches[0].GetProperty("release").GetProperty("title").GetString());
        Assert.Equal(5, matches[0].GetProperty("release").GetProperty("position").GetInt32());
    }

    [Fact(DisplayName = "Import matches an artist alias only as possible")]
    public async Task Import_matches_an_artist_alias_only_as_possible()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid person = await CreateArtistAsync(client, "Richard D. James");
        Guid alias = await CreateArtistAsync(client, "Polygon Window");
        _ = await CreateAliasAsync(client, alias, person);
        Guid trackId = await CreateTrackAsync(client, "Quoth", 330, person);

        JsonElement match = Assert.Single(await ScanMatchesAsync(client, "Quoth", "Polygon Window", 330));

        Assert.Equal(trackId, match.GetProperty("id").GetGuid());
        Assert.Equal("possible", match.GetProperty("match").GetString());
        Assert.True(match.GetProperty("viaAlias").GetBoolean());
    }

    [Theory(DisplayName = "Tracks without a title match only by artist, version, and duration")]
    [InlineData("Untitled (Siriusmo Remix)", 240, true)]
    [InlineData("[untitled] (siriusmo remix)", 242, true)]
    [InlineData("Untitled (Siriusmo Remix)", 245, true)]
    [InlineData("Untitled (Siriusmo Remix)", 246, false)]
    [InlineData("Untitled (Siriusmo Mix)", 242, true)]
    [InlineData("Untitled (Siriusmo Mix)", 243, false)]
    [InlineData("Untitled (Siriusmo Remix)", null, false)]
    [InlineData("Untitled", 240, false)]
    public async Task Tracks_without_a_title_match_only_by_artist_version_and_duration(string title, int? durationSeconds, bool isOffered)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid artist = await CreateArtistAsync(client, "Modeselektor");
        Guid trackId = await CreateTrackAsync(client, "Untitled (Siriusmo Remix)", 240, artist);

        JsonElement[] matches = await ScanMatchesAsync(client, title, "Modeselektor", durationSeconds);

        if (!isOffered)
        {
            Assert.Empty(matches);
            return;
        }

        JsonElement match = Assert.Single(matches);
        Assert.Equal(trackId, match.GetProperty("id").GetGuid());
        Assert.Equal("possible", match.GetProperty("match").GetString());
        Assert.Equal("noTitle", match.GetProperty("reason").GetString());
        Assert.True(match.GetProperty("hasNoTitle").GetBoolean());
    }

    [Theory(DisplayName = "Untitled tracks without a version need nearly the same length")]
    [InlineData(242, 1)]
    [InlineData(243, 0)]
    public async Task Untitled_tracks_without_a_version_need_nearly_the_same_length(int durationSeconds, int expectedMatches)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid artist = await CreateArtistAsync(client, "Modeselektor");
        _ = await CreateTrackAsync(client, "Untitled", 240, artist);

        Assert.Equal(expectedMatches, (await ScanMatchesAsync(client, "Untitled", "Modeselektor", durationSeconds)).Length);
    }

    [Theory(DisplayName = "A remix in the import finds the track that credits the remixer instead of naming it in the title")]
    [InlineData("Untitled (Siriusmo Remix)", 215, true)]
    [InlineData("Untitled (Siriusmo Remix)", 216, false)]
    [InlineData("Untitled (Shackleton Remix)", 210, false)]
    [InlineData("Rusty Nails (siriusmo remix)", null, true)]
    [InlineData("Rusty Nails (Shackleton Remix)", 210, false)]
    public async Task A_remix_in_the_import_finds_the_track_that_credits_the_remixer(string title, int? durationSeconds, bool isOffered)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid artist = await CreateArtistAsync(client, "Modeselektor");
        Guid siriusmo = await CreateArtistAsync(client, "Siriusmo");
        Guid housemeister = await CreateArtistAsync(client, "Housemeister");
        string baseTitle = title.Split(" (")[0];
        Guid remix = await CreateRemixAsync(client, baseTitle, 210, artist, siriusmo);
        _ = await CreateRemixAsync(client, baseTitle, 210, artist, housemeister);
        _ = await CreateTrackAsync(client, baseTitle, 210, artist);

        JsonElement[] matches = await ScanMatchesAsync(client, title, "Modeselektor", durationSeconds);

        Assert.Equal(isOffered ? [remix] : [], matches.Select(match => match.GetProperty("id").GetGuid()));
        Assert.All(matches, match => Assert.Equal(
            ("possible", "remixerCredit"),
            (match.GetProperty("match").GetString(), match.GetProperty("reason").GetString())));
    }

    [Theory(DisplayName = "Different spellings of one version match as possible, and different versions do not match")]
    [InlineData("Rusty Nails (Shackleton Remix)", "Rusty Nails (Shackleton Rmx)", null, "possible")]
    [InlineData("Rusty Nails (T++ Rmx)", "Rusty Nails [T++ Remix]", null, "possible")]
    [InlineData("Do You Dream (Original Mix)", "Do You Dream? (Original)", null, "possible")]
    [InlineData("High On You (Original Mix)", "High On You (Original Version)", null, "possible")]
    [InlineData("Cosmocode feat. Voltague", "Cosmocode", null, "possible")]
    [InlineData("Feat. Liette", "Liette", null, null)]
    [InlineData("Slammin (Acapella)", "Slammin (Accapella)", null, "possible")]
    [InlineData("The Weekend (12 Inch Mix)", "The Weekend (12\" Mix)", null, "possible")]
    [InlineData("Whole (Steve Angellos Dub)", "Whole (Steve Angello's Dub)", null, "exact")]
    [InlineData("Knowing We 'll Be Here", "Knowing We'll Be Here", null, "exact")]
    [InlineData("Rock ’n’ Roll", "Rock n Roll", null, "exact")]
    [InlineData("Звездочка", "Звёздочка", null, "possible")]
    [InlineData("Do You Dream (Steve Angello Mix)", "Do You Dream (Steve Angello Remix)", 242, "possible")]
    [InlineData("Replay The Night (Gabriel & Dresden Remix)", "Replay The Night (Gabriel & Dresden Mix)", 444, null)]
    [InlineData("Replay The Night (Gabriel & Dresden Remix)", "Replay The Night (Gabriel & Dresden Mix)", null, null)]
    [InlineData("Euro (Limited Mix)", "Euro (Limited Edit)", 240, null)]
    public async Task Different_spellings_of_one_version_match_as_possible(
        string imported, string existing, int? durationSeconds, string? expected)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid artist = await CreateArtistAsync(client, "Moderat");
        _ = await CreateTrackAsync(client, existing, 240, artist);

        JsonElement[] matches = await ScanMatchesAsync(client, imported, "Moderat", durationSeconds);

        Assert.Equal(expected, matches.SingleOrDefault() is { ValueKind: JsonValueKind.Object } match
            ? match.GetProperty("match").GetString()
            : null);
    }

    [Fact(DisplayName = "Manual track search describes tracks of any artist and stays inside the collection")]
    public async Task Manual_track_search_describes_tracks_of_any_artist_and_stays_inside_the_collection()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid artist = await CreateArtistAsync(client, "Modeselektor");
        Guid trackId = await CreateTrackAsync(client, "[untitled] (Dub)", 240, artist);

        using HttpResponseMessage response = await client.GetAsync("/api/imports/track-candidates?query=untitled");
        using JsonDocument document = await ReadJsonAsync(response);
        JsonElement match = Assert.Single(document.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(trackId, match.GetProperty("id").GetGuid());
        Assert.Equal("search", match.GetProperty("match").GetString());
        Assert.Equal("Modeselektor", Assert.Single(match.GetProperty("artists").EnumerateArray()).GetString());

        using HttpClient otherUser = await CreateOtherUserAsync(host, client);
        using HttpResponseMessage otherResponse = await otherUser.GetAsync("/api/imports/track-candidates?query=untitled");
        using JsonDocument otherDocument = await ReadJsonAsync(otherResponse);
        Assert.Empty(otherDocument.RootElement.GetProperty("items").EnumerateArray());
    }

    [Theory(DisplayName = "A remix of a track without a title preselects only the single original on the same release")]
    [InlineData(1, "draftTrack")]
    [InlineData(2, null)]
    [InlineData(0, null)]
    public async Task A_remix_of_a_track_without_a_title_preselects_only_the_single_original_on_the_same_release(
        int originalsOnRelease,
        string? preselectedKind)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid artist = await CreateArtistAsync(client, "Modeselektor");
        Guid stranger = await CreateArtistAsync(client, "Stranger");
        _ = await CreateTrackAsync(client, "Untitled", 200, stranger);
        Guid collectionOriginal = await CreateTrackAsync(client, "Untitled", 200, artist);
        (string, int?)[] files =
        [
            ("Untitled (Siriusmo Remix)", 240),
            .. Enumerable.Range(0, originalsOnRelease).Select(index => ("Untitled", (int?)(300 + (index * 30))))
        ];

        using JsonDocument scan = await ScanAsync(client, "Modeselektor", files);

        JsonElement suggestion = Assert.Single(scan.RootElement.GetProperty("relationSuggestions").EnumerateArray());
        JsonElement target = suggestion.GetProperty("suggested").GetProperty("target");
        Assert.Equal(preselectedKind, target.ValueKind == JsonValueKind.Null ? null : target.GetProperty("kind").GetString());
        JsonElement[] options = [.. suggestion.GetProperty("targetOptions").EnumerateArray()];
        Assert.Equal(originalsOnRelease + 1, options.Length);
        Assert.Equal(collectionOriginal, options[^1].GetProperty("id").GetGuid());
    }

    [Fact(DisplayName = "The no title marker is saved, confirmed, and exported without changing the title text")]
    public async Task The_no_title_marker_is_saved_confirmed_and_exported_without_changing_the_title_text()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid artist = await CreateArtistAsync(client, "Modeselektor");
        Guid trackId = await CreateTrackAsync(client, "Untitled (Siriusmo Remix)", 240, artist);

        using JsonDocument created = await GetJsonAsync(client, $"/api/tracks/{trackId}");
        Assert.True(created.RootElement.GetProperty("hasNoTitle").GetBoolean());

        await UpdateTrackAsync(client, trackId, "Untitled (Siriusmo Remix)", false);
        using JsonDocument cleared = await GetJsonAsync(client, $"/api/tracks/{trackId}");
        Assert.False(cleared.RootElement.GetProperty("hasNoTitle").GetBoolean());
        Assert.Equal("Untitled (Siriusmo Remix)", cleared.RootElement.GetProperty("title").GetString());

        using JsonDocument export = await GetJsonAsync(client, "/api/exports/json");
        JsonElement exported = Assert.Single(export.RootElement.GetProperty("tracks").EnumerateArray());
        Assert.False(exported.GetProperty("hasNoTitle").GetBoolean());
        Assert.Equal("Untitled (Siriusmo Remix)", exported.GetProperty("title").GetString());
    }

    [Fact(DisplayName = "A linked import row keeps its own title in the saved draft until the link is removed")]
    public async Task A_linked_import_row_keeps_its_own_title_in_the_saved_draft_until_the_link_is_removed()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Guid artist = await CreateArtistAsync(client, "Modeselektor");
        Guid trackId = await CreateTrackAsync(client, "Catalog Title", 240, artist);
        using JsonDocument scan = await ScanAsync(client, "Modeselektor", ("Untitled (Dub)", 240));
        string session = $"/api/imports/{scan.RootElement.GetProperty("id").GetGuid()}";
        JsonNode draft = JsonNode.Parse(scan.RootElement.GetProperty("drafts")[0].GetRawText())!;
        JsonNode row = draft["tracks"]![0]!;
        row["trackMode"] = "link";
        row["selectedTrackId"] = trackId;
        row["title"] = "Catalog Title";
        row["hasNoTitle"] = false;
        row["titleBeforeLink"] = "Untitled (Dub)";
        row["hadNoTitleBeforeLink"] = true;

        JsonElement linked = await SaveAndReopenRowAsync(client, session, draft);
        Assert.Equal("Catalog Title", linked.GetProperty("title").GetString());
        Assert.Equal("Untitled (Dub)", linked.GetProperty("titleBeforeLink").GetString());
        Assert.True(linked.GetProperty("hadNoTitleBeforeLink").GetBoolean());

        row["trackMode"] = "create";
        row["selectedTrackId"] = null;
        JsonElement unlinked = await SaveAndReopenRowAsync(client, session, draft);
        Assert.Equal(JsonValueKind.Null, unlinked.GetProperty("titleBeforeLink").ValueKind);
        Assert.False(unlinked.GetProperty("hadNoTitleBeforeLink").GetBoolean());
    }
}
