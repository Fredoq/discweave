using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace DiscWeave.Api.Tests;

public sealed partial class DesktopImportEndpointTests
{
    [Fact(DisplayName = "Loose trash marks only the requested pending candidates as trashed")]
    public async Task Loose_trash_marks_only_the_requested_pending_candidates_as_trashed()
    {
        using var root = TempImportRoot.Create();
        string firstPath = Path.Combine(root.Path, "01 First.flac");
        string secondPath = Path.Combine(root.Path, "02 Second.flac");
        await File.WriteAllTextAsync(firstPath, "fake flac 1");
        await File.WriteAllTextAsync(secondPath, "fake flac 2");
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        using JsonDocument scanDocument = await PostLooseScanAsync(
            client,
            root.Path,
            LooseAudioFile(root.Path, firstPath, "trash-hash-1", "First"),
            LooseAudioFile(root.Path, secondPath, "trash-hash-2", "Second"));
        Guid sessionId = scanDocument.RootElement.GetProperty("id").GetGuid();
        Guid firstId = LooseCandidateId(scanDocument, "01 First.flac");
        Guid secondId = LooseCandidateId(scanDocument, "02 Second.flac");

        using HttpResponseMessage response = await client.PostAsJsonAsync(
            $"/api/imports/{sessionId}/loose-file-trash",
            new { candidateIds = new[] { firstId } });
        using JsonDocument document = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("trashed", LooseCandidateDecision(document, firstId));
        Assert.Equal("pending", LooseCandidateDecision(document, secondId));
    }

    [Fact(DisplayName = "Loose trash rejects candidates that are no longer pending")]
    public async Task Loose_trash_rejects_candidates_that_are_no_longer_pending()
    {
        using var root = TempImportRoot.Create();
        string audioPath = Path.Combine(root.Path, "01 Only.flac");
        await File.WriteAllTextAsync(audioPath, "fake flac");
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        using JsonDocument scanDocument = await PostLooseScanAsync(
            client,
            root.Path,
            LooseAudioFile(root.Path, audioPath, "trash-hash-only", "Only"));
        Guid sessionId = scanDocument.RootElement.GetProperty("id").GetGuid();
        Guid candidateId = LooseCandidateId(scanDocument, "01 Only.flac");
        using HttpResponseMessage firstResponse = await client.PostAsJsonAsync(
            $"/api/imports/{sessionId}/loose-file-trash",
            new { candidateIds = new[] { candidateId } });

        using HttpResponseMessage secondResponse = await client.PostAsJsonAsync(
            $"/api/imports/{sessionId}/loose-file-trash",
            new { candidateIds = new[] { candidateId } });
        using JsonDocument secondDocument = await ReadJsonAsync(secondResponse);

        Assert.Equal(HttpStatusCode.OK, firstResponse.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, secondResponse.StatusCode);
        Assert.Equal("release_import_loose_file.already_consumed", secondDocument.RootElement.GetProperty("code").GetString());
    }

    [Fact(DisplayName = "Loose trash requires a selection and a known candidate")]
    public async Task Loose_trash_requires_a_selection_and_a_known_candidate()
    {
        using var root = TempImportRoot.Create();
        string audioPath = Path.Combine(root.Path, "01 Only.flac");
        await File.WriteAllTextAsync(audioPath, "fake flac");
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        using JsonDocument scanDocument = await PostLooseScanAsync(
            client,
            root.Path,
            LooseAudioFile(root.Path, audioPath, "trash-hash-known", "Only"));
        Guid sessionId = scanDocument.RootElement.GetProperty("id").GetGuid();

        using HttpResponseMessage emptyResponse = await client.PostAsJsonAsync(
            $"/api/imports/{sessionId}/loose-file-trash",
            new { candidateIds = Array.Empty<Guid>() });
        using HttpResponseMessage unknownResponse = await client.PostAsJsonAsync(
            $"/api/imports/{sessionId}/loose-file-trash",
            new { candidateIds = new[] { Guid.NewGuid() } });

        Assert.Equal(HttpStatusCode.BadRequest, emptyResponse.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unknownResponse.StatusCode);
    }

    [Fact(DisplayName = "Loose trash never overwrites a candidate consumed after it was read")]
    public async Task Loose_trash_never_overwrites_a_candidate_consumed_after_it_was_read()
    {
        using var root = TempImportRoot.Create();
        string audioPath = Path.Combine(root.Path, "01 Race.flac");
        await File.WriteAllTextAsync(audioPath, "fake flac");
        await using ApiTestHost host = await ApiTestHost.CreateAsync(_sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        using JsonDocument scanDocument = await PostLooseScanAsync(
            client,
            root.Path,
            LooseAudioFile(root.Path, audioPath, "trash-hash-race", "Race"));
        Guid candidateId = LooseCandidateId(scanDocument, "01 Race.flac");

        bool conflicted = await host.StaleLooseFileTrashConflictsAsync(candidateId);

        Assert.True(conflicted);
        Assert.Equal("attachedToRelease", await host.LooseFileDecisionAsync(candidateId));
    }

    private static Guid LooseCandidateId(JsonDocument document, string relativePath)
    {
        return document.RootElement.GetProperty("looseFileCandidates").EnumerateArray()
            .Single(candidate => candidate.GetProperty("relativePath").GetString() == relativePath)
            .GetProperty("id")
            .GetGuid();
    }

    private static string? LooseCandidateDecision(JsonDocument document, Guid candidateId)
    {
        return document.RootElement.GetProperty("looseFileCandidates").EnumerateArray()
            .Single(candidate => candidate.GetProperty("id").GetGuid() == candidateId)
            .GetProperty("decision")
            .GetString();
    }
}
