using System.Net;
using System.Text.Json;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Api.Tests;

public sealed class DatabaseBackupEndpointTests : IClassFixture<SqliteFixture>, IDisposable
{
    private readonly SqliteFixture _sqlite;
    private readonly string _backupRoot = Path.Combine(Path.GetTempPath(), $"discweave-api-backups-{Guid.CreateVersion7():N}");

    public DatabaseBackupEndpointTests(SqliteFixture sqlite)
    {
        _sqlite = sqlite;
        _ = Directory.CreateDirectory(_backupRoot);
    }

    public void Dispose()
    {
        Directory.Delete(_backupRoot, recursive: true);
    }

    [Fact(DisplayName = "Deleting an artist first writes a safety backup of the database")]
    public async Task Deleting_an_artist_first_writes_a_safety_backup_of_the_database()
    {
        string backupDirectory = Path.Combine(_backupRoot, "backups");
        await using ApiTestHost host = await ApiTestHost.CreateAsync(
            _sqlite,
            new Dictionary<string, string?>
            {
                ["DiscWeave:Backups:Directory"] = backupDirectory,
                // The startup scheduled backup would otherwise stand in for the pre-delete backup.
                ["DiscWeave:Backups:OperationBackupMinimumSpacingMinutes"] = "0",
            });
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        ArtistId artistId = await host.SeedArtistAsync(Person.Create(host.DefaultCollectionId, ArtistId.New(), "Gillian Gilbert"));

        using HttpResponseMessage response = await client.SendAsync(DeleteArtistRequest(artistId));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Contains(
            Directory.GetFiles(backupDirectory),
            backup => backup.EndsWith("-before-artist-delete.sqlite", StringComparison.Ordinal));
    }

    [Fact(DisplayName = "Deleting an artist is refused and changes nothing when the safety backup fails")]
    public async Task Deleting_an_artist_is_refused_and_changes_nothing_when_the_safety_backup_fails()
    {
        string blockedDirectory = Path.Combine(_backupRoot, "blocked");
        await File.WriteAllTextAsync(blockedDirectory, "not a directory");
        await using ApiTestHost host = await ApiTestHost.CreateAsync(
            _sqlite,
            new Dictionary<string, string?> { ["DiscWeave:Backups:Directory"] = blockedDirectory });
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        ArtistId artistId = await host.SeedArtistAsync(Person.Create(host.DefaultCollectionId, ArtistId.New(), "Gillian Gilbert"));

        using HttpResponseMessage response = await client.SendAsync(DeleteArtistRequest(artistId));
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("backup.failed", document.RootElement.GetProperty("code").GetString());
        Assert.NotNull(await host.FindArtistAsync(artistId));
    }

    [Fact(DisplayName = "A rejected delete confirmation does not write a backup")]
    public async Task A_rejected_delete_confirmation_does_not_write_a_backup()
    {
        string backupDirectory = Path.Combine(_backupRoot, "backups");
        await using ApiTestHost host = await ApiTestHost.CreateAsync(
            _sqlite,
            new Dictionary<string, string?>
            {
                ["DiscWeave:Backups:Directory"] = backupDirectory,
                ["DiscWeave:Backups:OperationBackupMinimumSpacingMinutes"] = "0",
            });
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        ArtistId artistId = await host.SeedArtistAsync(Person.Create(host.DefaultCollectionId, ArtistId.New(), "Gillian Gilbert"));

        using HttpResponseMessage response = await client.DeleteAsync($"/api/artists/{artistId}");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.DoesNotContain(
            Directory.Exists(backupDirectory) ? Directory.GetFiles(backupDirectory) : [],
            backup => backup.Contains("-before-", StringComparison.Ordinal));
    }

    private static HttpRequestMessage DeleteArtistRequest(ArtistId artistId)
    {
        HttpRequestMessage request = new(HttpMethod.Delete, $"/api/artists/{artistId}");
        request.Headers.Add("X-DiscWeave-Confirm-Delete", $"artist:{artistId}");

        return request;
    }
}
