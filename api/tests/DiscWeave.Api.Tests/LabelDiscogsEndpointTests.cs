using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DiscWeave.Api.Features.Labels;
using DiscWeave.Application.ExternalMetadata;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace DiscWeave.Api.Tests;

public sealed class LabelDiscogsEndpointTests : IClassFixture<SqliteFixture>, IDisposable
{
    private readonly SqliteFixture _sqlite;
    private readonly string _directory = Path.Combine(Path.GetTempPath(), "discweave-label-catalog-" + Guid.NewGuid());

    public LabelDiscogsEndpointTests(SqliteFixture sqlite)
    {
        _sqlite = sqlite;
    }

    [Fact(DisplayName = "Label catalog selection is verified and paged results remain unmatched without identity evidence")]
    public async Task Label_catalog_selection_is_verified_and_paged_results_remain_unmatched_without_identity_evidence()
    {
        var provider = new Provider();
        await using ApiTestHost host = await HostAsync(provider);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        string root = await LabelRootAsync(client);
        LabelDiscogsPreferences? empty = await client.GetFromJsonAsync<LabelDiscogsPreferences>(root + "/preferences");
        Assert.Null(empty!.DiscogsLabelId);
        using HttpResponseMessage search = await client.GetAsync(root + "/search?query=Label");
        Assert.Equal(HttpStatusCode.OK, search.StatusCode);
        using HttpResponseMessage saved = await client.PutAsJsonAsync(root + "/preferences", new { discogsLabelId = "123", prefixes = (string[])[" ABC ", "abc"] });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal("ABC", Assert.Single((await saved.Content.ReadFromJsonAsync<LabelDiscogsPreferences>())!.Prefixes));
        Assert.Equal(1, provider.Lookups);
        LabelDiscogsCatalogResponse? catalog = await client.GetFromJsonAsync<LabelDiscogsCatalogResponse>(root + "/catalog?page=2");
        Assert.Equal(2, catalog!.Page);
        Assert.Equal("unmatched", Assert.Single(catalog.Items).MatchKind);
        Assert.Equal("ABC 01", catalog.Items[0].CatalogNumber);
        using HttpResponseMessage release = await client.PostAsJsonAsync("/api/releases", new { title = "Album", artistCredits = new[] { new { name = "Artist", role = "mainArtist" } } });
        _ = release.EnsureSuccessStatusCode();
        using var releaseJson = JsonDocument.Parse(await release.Content.ReadAsStringAsync());
        Guid releaseId = releaseJson.RootElement.GetProperty("id").GetGuid();
        await host.SetReviewReleaseSourceAsync(releaseId, "release", "456");
        LabelDiscogsCatalogResponse? matched = await client.GetFromJsonAsync<LabelDiscogsCatalogResponse>(root + "/catalog?page=2");
        Assert.Equal("exact", matched!.Items[0].MatchKind);
        Assert.Equal(releaseId, Assert.Single(matched.Items[0].Matches).ReleaseId);
        using HttpResponseMessage cleared = await client.PutAsJsonAsync(root + "/preferences", new { discogsLabelId = (string?)null, prefixes = Array.Empty<string>() });
        Assert.Equal(HttpStatusCode.OK, cleared.StatusCode);
        Assert.Equal(1, provider.Lookups);
        using HttpResponseMessage noSelection = await client.GetAsync(root + "/catalog");
        Assert.Equal(HttpStatusCode.Conflict, noSelection.StatusCode);
    }

    [Fact(DisplayName = "A Discogs number is added after the recorded one, survives a reload and can be undone")]
    public async Task A_Discogs_number_is_added_after_the_recorded_one_survives_a_reload_and_can_be_undone()
    {
        await using ApiTestHost host = await HostAsync(new Provider());
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        string root = await LabelRootAsync(client);
        string numbers = root.Replace("/discogs", "/catalog-numbers", StringComparison.Ordinal);
        using HttpResponseMessage saved = await client.PutAsJsonAsync(root + "/preferences", new { discogsLabelId = "123", prefixes = Array.Empty<string>() });
        _ = saved.EnsureSuccessStatusCode();
        Guid releaseId = await CreateReleaseAsync(client);

        LabelDiscogsCatalogItemResponse offered = await CatalogItemAsync(client, root);
        Assert.Equal("otherNumber", offered.MatchKind);
        Assert.Equal(["XYZ 9"], Assert.Single(offered.Matches).CatalogNumbers);

        LabelCatalogNumberResponse added = await SendNumberAsync(client, numbers, releaseId, " ABC 01 ");
        Assert.True(added.Changed);
        Assert.Equal(["XYZ 9", "ABC 01"], added.CatalogNumbers);
        Assert.False((await SendNumberAsync(client, numbers, releaseId, "abc-01")).Changed);
        LabelDiscogsCatalogItemResponse matched = await CatalogItemAsync(client, root);
        Assert.Equal("catalogNumber", matched.MatchKind);
        Assert.Equal(["XYZ 9", "ABC 01"], Assert.Single(matched.Matches).CatalogNumbers);

        LabelCatalogNumberResponse undone = await SendNumberAsync(client, numbers + "/undo", releaseId, "ABC 01");
        Assert.True(undone.Changed);
        Assert.Equal("otherNumber", (await CatalogItemAsync(client, root)).MatchKind);
    }

    [Fact(DisplayName = "A number saved on a various artists release is matched on the next catalog load")]
    public async Task A_number_saved_on_a_various_artists_release_is_matched_on_the_next_catalog_load()
    {
        await using ApiTestHost host = await HostAsync(new Provider());
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        string root = await LabelRootAsync(client);
        using HttpResponseMessage saved = await client.PutAsJsonAsync(root + "/preferences", new { discogsLabelId = "123", prefixes = Array.Empty<string>() });
        _ = saved.EnsureSuccessStatusCode();
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/releases", new { title = "Album", isVariousArtists = true, labels = new[] { new { name = "Label", catalogNumber = "XYZ 9" } } });
        _ = created.EnsureSuccessStatusCode();
        using var release = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        Guid releaseId = release.RootElement.GetProperty("id").GetGuid();
        Assert.Equal("unmatched", (await CatalogItemAsync(client, root)).MatchKind);

        using HttpResponseMessage updated = await client.PutAsJsonAsync($"/api/releases/{releaseId}", new
        {
            title = "Album",
            isVariousArtists = true,
            labels = new[] { new { name = "Label", catalogNumber = "XYZ 9" }, new { name = "Label", catalogNumber = "ABC#01" } }
        });
        _ = updated.EnsureSuccessStatusCode();
        LabelDiscogsCatalogItemResponse matched = await CatalogItemAsync(client, root);
        Assert.Equal("catalogNumber", matched.MatchKind);
        Assert.Equal(["XYZ 9", "ABC#01"], Assert.Single(matched.Matches).CatalogNumbers);
    }

    [Fact(DisplayName = "A confirmed match with the same number survives a reload and can be undone")]
    public async Task A_confirmed_match_with_the_same_number_survives_a_reload_and_can_be_undone()
    {
        await using ApiTestHost host = await HostAsync(new Provider());
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        string root = await LabelRootAsync(client);
        using HttpResponseMessage saved = await client.PutAsJsonAsync(root + "/preferences", new { discogsLabelId = "123", prefixes = Array.Empty<string>() });
        _ = saved.EnsureSuccessStatusCode();
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/releases", new { title = "Different", isVariousArtists = true, labels = new[] { new { name = "Label", catalogNumber = "ABC#01" } } });
        _ = created.EnsureSuccessStatusCode();
        using var release = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        Guid releaseId = release.RootElement.GetProperty("id").GetGuid();
        Assert.Equal("possible", (await CatalogItemAsync(client, root)).MatchKind);

        string matches = root + "/confirmed-matches";
        Assert.Equal(HttpStatusCode.NoContent, await ConfirmAsync(client, matches, releaseId, "456"));
        LabelDiscogsCatalogItemResponse confirmed = await CatalogItemAsync(client, root);
        Assert.Equal("catalogNumber", confirmed.MatchKind);
        Assert.Equal(releaseId, Assert.Single(confirmed.Matches).ReleaseId);
        Assert.Equal(HttpStatusCode.NoContent, await ConfirmAsync(client, matches + "/undo", releaseId, "456"));
        Assert.Equal("possible", (await CatalogItemAsync(client, root)).MatchKind);

        Assert.Equal(HttpStatusCode.BadRequest, await ConfirmAsync(client, matches, releaseId, "../456"));
        Assert.Equal(HttpStatusCode.NotFound, await ConfirmAsync(client, matches, Guid.NewGuid(), "456"));
        using HttpResponseMessage user = await client.PostAsJsonAsync("/api/admin/users", new { email = "confirmed@example.com", password = "Password1!", isAdmin = false });
        _ = user.EnsureSuccessStatusCode();
        HttpClient other = host.CreateClient();
        using HttpResponseMessage login = await other.PostAsJsonAsync("/api/auth/login", new { email = "confirmed@example.com", password = "Password1!" });
        _ = login.EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NotFound, await ConfirmAsync(other, matches, releaseId, "456"));
    }

    private static async Task<HttpStatusCode> ConfirmAsync(HttpClient client, string path, Guid releaseId, string externalId)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync(path, new { releaseId, externalId });
        return response.StatusCode;
    }

    [Fact(DisplayName = "A Discogs number fills an unrecorded one without changing the label order")]
    public async Task A_Discogs_number_fills_an_unrecorded_one_without_changing_the_label_order()
    {
        await using ApiTestHost host = await HostAsync(new Provider());
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        string root = await LabelRootAsync(client);
        string numbers = root.Replace("/discogs", "/catalog-numbers", StringComparison.Ordinal);
        using HttpResponseMessage saved = await client.PutAsJsonAsync(root + "/preferences", new { discogsLabelId = "123", prefixes = Array.Empty<string>() });
        _ = saved.EnsureSuccessStatusCode();
        Guid releaseId = await CreateReleaseAsync(client, new { name = "Label", catalogNumber = (string?)null }, new { name = "Co-label", catalogNumber = (string?)"CO 1" });

        LabelDiscogsCatalogItemResponse offered = await CatalogItemAsync(client, root);
        Assert.Equal("otherNumber", offered.MatchKind);
        Assert.Empty(Assert.Single(offered.Matches).CatalogNumbers);
        Assert.Equal(["ABC 01"], (await SendNumberAsync(client, numbers, releaseId, "ABC 01")).CatalogNumbers);
        Assert.Equal(["ABC 01", "CO 1"], await RecordedNumbersAsync(client, releaseId));
        Assert.Empty((await SendNumberAsync(client, numbers + "/undo", releaseId, "ABC 01")).CatalogNumbers);
        Assert.Equal(["", "CO 1"], await RecordedNumbersAsync(client, releaseId));
    }

    [Fact(DisplayName = "Catalog numbers are refused for invalid input and releases outside the label or collection")]
    public async Task Catalog_numbers_are_refused_for_invalid_input_and_releases_outside_the_label_or_collection()
    {
        await using ApiTestHost host = await HostAsync(new Provider());
        HttpClient owner = await host.CreateAuthenticatedClientAsync();
        string numbers = (await LabelRootAsync(owner)).Replace("/discogs", "/catalog-numbers", StringComparison.Ordinal);
        Guid releaseId = await CreateReleaseAsync(owner);
        foreach (string? invalid in new[] { null, " ", "none", new string('A', 257) })
        {
            using HttpResponseMessage refused = await owner.PostAsJsonAsync(numbers, new { releaseId, catalogNumber = invalid });
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        }

        using HttpResponseMessage otherLabel = await owner.PostAsJsonAsync($"/api/labels/{Guid.NewGuid()}/catalog-numbers", new { releaseId, catalogNumber = "ABC 01" });
        Assert.Equal(HttpStatusCode.NotFound, otherLabel.StatusCode);
        using HttpResponseMessage created = await owner.PostAsJsonAsync("/api/admin/users", new { email = "other-number@example.com", password = "Password1!", isAdmin = false });
        _ = created.EnsureSuccessStatusCode();
        HttpClient other = host.CreateClient();
        using HttpResponseMessage login = await other.PostAsJsonAsync("/api/auth/login", new { email = "other-number@example.com", password = "Password1!" });
        _ = login.EnsureSuccessStatusCode();
        using HttpResponseMessage foreign = await other.PostAsJsonAsync(numbers, new { releaseId, catalogNumber = "ABC 01" });
        Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
    }

    private static async Task<Guid> CreateReleaseAsync(HttpClient client, params object[] labels)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/releases", new
        {
            title = "Album",
            artistCredits = new[] { new { name = "Artist", role = "mainArtist" } },
            labels = labels.Length > 0 ? labels : [new { name = "Label", catalogNumber = "XYZ 9" }]
        });
        _ = response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<string[]> RecordedNumbersAsync(HttpClient client, Guid releaseId)
    {
        using var json = JsonDocument.Parse(await client.GetStringAsync($"/api/releases/{releaseId}"));
        return [.. json.RootElement.GetProperty("labels").EnumerateArray().Select(label => label.GetProperty("catalogNumber").GetString() ?? "")];
    }

    private static async Task<LabelDiscogsCatalogItemResponse> CatalogItemAsync(HttpClient client, string root)
    {
        return Assert.Single((await client.GetFromJsonAsync<LabelDiscogsCatalogResponse>(root + "/catalog"))!.Items);
    }

    private static async Task<LabelCatalogNumberResponse> SendNumberAsync(HttpClient client, string path, Guid releaseId, string catalogNumber)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync(path, new { releaseId, catalogNumber });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<LabelCatalogNumberResponse>())!;
    }

    [Fact(DisplayName = "Foreign collection requests fail before calling Discogs or reading preferences")]
    public async Task Foreign_collection_requests_fail_before_calling_Discogs_or_reading_preferences()
    {
        var provider = new Provider();
        await using ApiTestHost host = await HostAsync(provider);
        HttpClient owner = await host.CreateAuthenticatedClientAsync();
        string root = await LabelRootAsync(owner);
        using HttpResponseMessage created = await owner.PostAsJsonAsync("/api/admin/users", new { email = "other-label@example.com", password = "Password1!", isAdmin = false });
        _ = created.EnsureSuccessStatusCode();
        HttpClient other = host.CreateClient();
        using HttpResponseMessage login = await other.PostAsJsonAsync("/api/auth/login", new { email = "other-label@example.com", password = "Password1!" });
        _ = login.EnsureSuccessStatusCode();
        foreach (string suffix in new[] { "/preferences", "/search?query=Label", "/catalog" })
        {
            using HttpResponseMessage foreign = await other.GetAsync(root + suffix);
            Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
        }

        using HttpResponseMessage save = await other.PutAsJsonAsync(root + "/preferences", new { discogsLabelId = "123", prefixes = Array.Empty<string>() });
        Assert.Equal(HttpStatusCode.NotFound, save.StatusCode);
        Assert.Equal(0, provider.Lookups);
        Assert.Equal(0, provider.Searches);
        using HttpResponseMessage anonymous = await host.CreateClient().GetAsync(root + "/preferences");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
    }

    [Fact(DisplayName = "Invalid input does not invoke the provider")]
    public async Task Invalid_input_does_not_invoke_the_provider()
    {
        var provider = new Provider();
        await using ApiTestHost host = await HostAsync(provider);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        string root = await LabelRootAsync(client);
        using HttpResponseMessage invalid = await client.PutAsJsonAsync(root + "/preferences", new { discogsLabelId = "https://evil.invalid", prefixes = (string[])["ABC"] });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        using HttpResponseMessage noPrefixes = await client.PutAsJsonAsync(root + "/preferences", new { discogsLabelId = "123" });
        Assert.Equal(HttpStatusCode.BadRequest, noPrefixes.StatusCode);
        using HttpResponseMessage page = await client.GetAsync(root + "/catalog?page=0");
        Assert.Equal(HttpStatusCode.BadRequest, page.StatusCode);
        using HttpResponseMessage query = await client.GetAsync(root + "/search?query=");
        Assert.Equal(HttpStatusCode.BadRequest, query.StatusCode);
        Assert.Equal(0, provider.Lookups);
        Assert.Equal(0, provider.Searches);
    }

    private Task<ApiTestHost> HostAsync(Provider provider)
    {
        return ApiTestHost.CreateAsync(_sqlite,
            new Dictionary<string, string?> { ["DiscWeave:LabelDiscogsPreferencesDirectory"] = _directory, ["DiscWeave:ConfirmedDiscogsMatchesDirectory"] = Path.Combine(_directory, "confirmed") }, configureServices: services =>
            {
                _ = services.RemoveAll<IDiscogsLabelCatalogProvider>();
                _ = services.AddSingleton<IDiscogsLabelCatalogProvider>(provider);
            });
    }

    private static async Task<string> LabelRootAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/labels", new { name = "Label" });
        _ = response.EnsureSuccessStatusCode();
        LabelResponse label = (await response.Content.ReadFromJsonAsync<LabelResponse>())!;
        return $"/api/labels/{label.Id}/discogs";
    }

    public void Dispose()
    {
        if (Directory.Exists(_directory))
        {
            Directory.Delete(_directory, true);
        }
    }

    private sealed class Provider : IDiscogsLabelCatalogProvider
    {
        public int Lookups { get; private set; }
        public int Searches { get; private set; }
        public Task<ExternalMetadataResult<DiscogsLabelCandidate>> GetLabelAsync(string externalId, CancellationToken cancellationToken)
        {
            Lookups++;
            return Task.FromResult(new ExternalMetadataResult<DiscogsLabelCandidate>(new DiscogsLabelCandidate("123", "Label")));
        }

        public Task<ExternalMetadataResult<ExternalMetadataSearchResult<DiscogsLabelCandidate>>> SearchLabelsAsync(string query, CancellationToken cancellationToken)
        {
            Searches++;
            return Task.FromResult(new ExternalMetadataResult<ExternalMetadataSearchResult<DiscogsLabelCandidate>>(new ExternalMetadataSearchResult<DiscogsLabelCandidate>([new("123", "Label")], 1)));
        }

        public Task<ExternalMetadataResult<DiscogsLabelCatalogPage>> GetLabelReleasesAsync(string externalId, int page, CancellationToken cancellationToken)
        {
            return Task.FromResult(new ExternalMetadataResult<DiscogsLabelCatalogPage>(new DiscogsLabelCatalogPage([new("456", "ABC 01", "Artist", "Album", 2000, "LP")], page, 100, 101, 2)));
        }
    }
}
