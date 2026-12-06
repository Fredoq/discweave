using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DiscWeave.Api.Features.Labels;
using DiscWeave.Domain.SharedKernel.Ids;
using Microsoft.Extensions.Configuration;

namespace DiscWeave.Api.Tests;

public sealed partial class DesktopImportConfirmationDetailsTests
{
    [Fact(DisplayName = "Desktop import confirmation reuses a renamed label through its Discogs link")]
    public async Task Desktop_import_confirmation_reuses_a_renamed_label_through_its_Discogs_link()
    {
        using var root = TempImportRoot.Create();
        using var preferencesDirectory = TempImportRoot.Create();
        await using ApiTestHost host = await DiscogsLabelHostAsync(preferencesDirectory.Path);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        _ = await CreateArtistAsync(client, "Existing Import Artist");
        Guid linkedLabelId = await CreateLabelAsync(client, "PC Music");
        _ = await CreateLabelAsync(client, "Other Label");
        using (LabelDiscogsPreferencesStore store = PreferencesStore(preferencesDirectory.Path))
        {
            await store.SaveAsync(
                host.DefaultCollectionId,
                new LabelId(linkedLabelId),
                new LabelDiscogsPreferences("631074", "PC Music (3)", []),
                CancellationToken.None);
        }

        Guid releaseLabelId = await ConfirmWithLabelAsync(client, root.Path, "PC Music (3)", "631074");

        Assert.Equal(linkedLabelId, releaseLabelId);
        Assert.Equal(0, await CountLabelsAsync(client, "PC%20Music%20(3)"));
    }

    [Fact(DisplayName = "Desktop import confirmation falls back to the label name when no Discogs link matches")]
    public async Task Desktop_import_confirmation_falls_back_to_the_label_name_when_no_Discogs_link_matches()
    {
        using var root = TempImportRoot.Create();
        using var preferencesDirectory = TempImportRoot.Create();
        await using ApiTestHost host = await DiscogsLabelHostAsync(preferencesDirectory.Path);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        _ = await CreateArtistAsync(client, "Existing Import Artist");
        Guid namedLabelId = await CreateLabelAsync(client, "Warp Records");

        Guid releaseLabelId = await ConfirmWithLabelAsync(client, root.Path, "Warp Records", "23528");

        Assert.Equal(namedLabelId, releaseLabelId);
    }

    [Fact(DisplayName = "Desktop import confirmation links a newly created label to its Discogs label")]
    public async Task Desktop_import_confirmation_links_a_newly_created_label_to_its_Discogs_label()
    {
        using var root = TempImportRoot.Create();
        using var preferencesDirectory = TempImportRoot.Create();
        await using ApiTestHost host = await DiscogsLabelHostAsync(preferencesDirectory.Path);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        _ = await CreateArtistAsync(client, "Existing Import Artist");

        Guid releaseLabelId = await ConfirmWithLabelAsync(client, root.Path, "Fresh Discogs Label (2)", "777");

        using LabelDiscogsPreferencesStore store = PreferencesStore(preferencesDirectory.Path);
        IReadOnlyList<LabelId> linked = await store.FindLabelIdsByDiscogsLabelIdAsync(host.DefaultCollectionId, "777", CancellationToken.None);
        Assert.Equal(releaseLabelId, Assert.Single(linked).Value);
        LabelDiscogsPreferences preferences = await store.ReadAsync(host.DefaultCollectionId, new LabelId(releaseLabelId), CancellationToken.None);
        Assert.Equal("Fresh Discogs Label (2)", preferences.DiscogsLabelName);
    }

    private async Task<ApiTestHost> DiscogsLabelHostAsync(string preferencesDirectory)
    {
        return await ApiTestHost.CreateAsync(
            _sqlite,
            new Dictionary<string, string?> { ["DiscWeave:LabelDiscogsPreferencesDirectory"] = preferencesDirectory });
    }

    private static LabelDiscogsPreferencesStore PreferencesStore(string preferencesDirectory)
    {
        IConfiguration configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["DiscWeave:LabelDiscogsPreferencesDirectory"] = preferencesDirectory })
            .Build();
        return new LabelDiscogsPreferencesStore(configuration);
    }

    private static async Task<Guid> ConfirmWithLabelAsync(HttpClient client, string rootPath, string labelName, string discogsLabelId)
    {
        string releaseDirectory = Path.Combine(rootPath, "[PCVOL1, 2016-07-15] Various - PC Music Volume 1");
        _ = Directory.CreateDirectory(releaseDirectory);
        string audioPath = Path.Combine(releaseDirectory, "01 Hey QT.flac");
        string coverPath = Path.Combine(releaseDirectory, "cover.jpg");
        await File.WriteAllTextAsync(audioPath, "flac");
        await File.WriteAllTextAsync(coverPath, "cover");
        Guid artistId = await FindArtistIdAsync(client, "Existing Import Artist");

        using JsonDocument scan = await PostScanAsync(client, rootPath, audioPath, coverPath);
        Guid sessionId = scan.RootElement.GetProperty("id").GetGuid();
        JsonElement draft = scan.RootElement.GetProperty("drafts")[0];
        Guid draftId = draft.GetProperty("id").GetGuid();
        Guid trackId = draft.GetProperty("tracks")[0].GetProperty("id").GetGuid();
        object[] labels =
        [
            new { labelId = (Guid?)null, name = labelName, catalogNumber = "PCVOL1", hasNoCatalogNumber = false, discogsLabelId }
        ];

        using HttpResponseMessage updateResponse = await client.PutAsJsonAsync(
            $"/api/imports/{sessionId}/drafts/{draftId}",
            ReviewedDraftPayload(artistId, Guid.Empty, trackId, labels: labels));
        using JsonDocument update = await ReadJsonAsync(updateResponse);
        Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);
        Assert.Equal(
            discogsLabelId,
            update.RootElement.GetProperty("drafts")[0].GetProperty("labels")[0].GetProperty("discogsLabelId").GetString());

        using HttpResponseMessage confirmResponse = await client.PostAsync($"/api/imports/{sessionId}/drafts/{draftId}/confirm", null);
        Assert.Equal(HttpStatusCode.OK, confirmResponse.StatusCode);

        using HttpResponseMessage releaseResponse = await client.GetAsync("/api/releases?search=Edited%20Fallen&limit=10&offset=0");
        using JsonDocument releases = await ReadJsonAsync(releaseResponse);
        JsonElement releaseLabel = Assert.Single(releases.RootElement.GetProperty("items")[0].GetProperty("labels").EnumerateArray());
        return releaseLabel.GetProperty("labelId").GetGuid();
    }

    private static async Task<Guid> FindArtistIdAsync(HttpClient client, string name)
    {
        using HttpResponseMessage response = await client.GetAsync($"/api/artists?search={Uri.EscapeDataString(name)}&limit=10&offset=0");
        using JsonDocument document = await ReadJsonAsync(response);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return document.RootElement.GetProperty("items")[0].GetProperty("id").GetGuid();
    }

    private static async Task<int> CountLabelsAsync(HttpClient client, string encodedSearch)
    {
        using HttpResponseMessage response = await client.GetAsync($"/api/labels?search={encodedSearch}&limit=10&offset=0");
        using JsonDocument document = await ReadJsonAsync(response);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return document.RootElement.GetProperty("items").EnumerateArray()
            .Count(label => label.GetProperty("name").GetString() == "PC Music (3)");
    }
}
