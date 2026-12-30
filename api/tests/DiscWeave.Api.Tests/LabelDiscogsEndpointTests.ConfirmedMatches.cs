using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DiscWeave.Api.Features.Labels;

namespace DiscWeave.Api.Tests;

public sealed partial class LabelDiscogsEndpointTests
{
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
}
