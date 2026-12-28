using System.Net;
using System.Net.Http.Headers;
using DiscWeave.Application.Catalog.CoverArtwork;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Infrastructure.ExternalMetadata.CoverArtArchive;
using DiscWeave.Infrastructure.ExternalMetadata.MusicBrainz;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace DiscWeave.Infrastructure.Tests;

public sealed partial class CoverArtArchiveProviderTests
{
    [Theory]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    public async Task Search_retries_after_a_busy_response(HttpStatusCode status)
    {
        int calls = 0;
        var handler = new FakeHandler(_ => ++calls == 1 ? Busy(status) : Json("{\"releases\":[]}"));

        Assert.Empty(await RunAsync(handler, SearchAsync));

        Assert.Equal(2, handler.Requests.Count);
    }

    [Fact]
    public async Task Search_names_MusicBrainz_when_every_retry_is_declined()
    {
        var handler = new FakeHandler(_ => Busy(HttpStatusCode.ServiceUnavailable));

        DomainException exception = await Assert.ThrowsAsync<DomainException>(() => RunAsync(handler, SearchAsync));

        Assert.Equal("external_cover.busy", exception.Code);
        Assert.StartsWith("MusicBrainz is overloaded", exception.Message, StringComparison.Ordinal);
        Assert.Equal(3, handler.Requests.Count);
    }

    [Fact]
    public async Task Covers_name_Cover_Art_Archive_when_every_retry_is_declined()
    {
        var handler = new FakeHandler(_ => Busy(HttpStatusCode.ServiceUnavailable));

        DomainException exception = await Assert.ThrowsAsync<DomainException>(() =>
            RunAsync(handler, provider => provider.GetFrontCoversAsync(Edition, CancellationToken.None)));

        Assert.StartsWith("Cover Art Archive is overloaded", exception.Message, StringComparison.Ordinal);
        Assert.Equal(3, handler.Requests.Count);
    }

    [Fact]
    public async Task Covers_name_Internet_Archive_when_the_redirect_destination_declines()
    {
        var handler = new FakeHandler(request => request.RequestUri!.Host == "coverartarchive.org"
            ? Redirect("https://archive.org/download/mbid-test/index.json")
            : Busy(HttpStatusCode.ServiceUnavailable));

        DomainException exception = await Assert.ThrowsAsync<DomainException>(() =>
            RunAsync(handler, provider => provider.GetFrontCoversAsync(Edition, CancellationToken.None)));

        Assert.StartsWith("Internet Archive is overloaded", exception.Message, StringComparison.Ordinal);
        Assert.Equal(4, handler.Requests.Count);
    }

    [Fact]
    public async Task Search_waits_for_the_requested_retry_delay()
    {
        var time = new FakeTimeProvider();
        int calls = 0;
        var handler = new FakeHandler(_ => ++calls == 1 ? Busy(HttpStatusCode.ServiceUnavailable, 5) : Json("{\"releases\":[]}"));
        using var client = new HttpClient(handler);
        using MusicBrainzRequestGate gate = CreateGate(time);
        Task<IReadOnlyList<CoverReleaseCandidate>> pending = SearchAsync(CreateProvider(client, gate, time));

        time.Advance(TimeSpan.FromSeconds(4));
        _ = Assert.Single(handler.Requests);
        time.Advance(TimeSpan.FromSeconds(1));

        Assert.Empty(await pending);
        Assert.Equal(2, handler.Requests.Count);
    }

    [Fact]
    public async Task Search_does_not_retry_when_the_requested_delay_is_too_long()
    {
        var handler = new FakeHandler(_ => Busy(HttpStatusCode.ServiceUnavailable, 30));

        DomainException exception = await Assert.ThrowsAsync<DomainException>(() => RunAsync(handler, SearchAsync));

        Assert.Equal("external_cover.busy", exception.Code);
        _ = Assert.Single(handler.Requests);
    }

    private static Task<IReadOnlyList<CoverReleaseCandidate>> SearchAsync(CoverArtArchiveProvider provider)
    {
        return provider.SearchReleasesAsync(new CoverReleaseSearchQuery("Artist", "Title"), CancellationToken.None);
    }

    private static async Task<T> RunAsync<T>(FakeHandler handler, Func<CoverArtArchiveProvider, Task<T>> action)
    {
        var time = new FakeTimeProvider();
        using var client = new HttpClient(handler);
        using MusicBrainzRequestGate gate = CreateGate(time);
        Task<T> pending = action(CreateProvider(client, gate, time));
        for (int second = 0; second < 30 && !pending.IsCompleted; second++)
        {
            time.Advance(TimeSpan.FromSeconds(1));
            _ = await Task.WhenAny(pending, Task.Delay(TimeSpan.FromMilliseconds(20)));
        }
        return await pending.WaitAsync(TimeSpan.FromSeconds(5));
    }

    private static MusicBrainzRequestGate CreateGate(TimeProvider time)
    {
        return new MusicBrainzRequestGate(BusyOptions(), time);
    }

    private static CoverArtArchiveProvider CreateProvider(HttpClient client, MusicBrainzRequestGate gate, TimeProvider time)
    {
        return new CoverArtArchiveProvider(client, BusyOptions(), gate, time);
    }

    private static IOptions<MusicBrainzOptions> BusyOptions()
    {
        return Options.Create(new MusicBrainzOptions { Enabled = true, ApplicationVersion = "1", Contact = "https://example.com" });
    }

    private static HttpResponseMessage Busy(HttpStatusCode status, int? retryAfterSeconds = null)
    {
        var response = new HttpResponseMessage(status);
        if (retryAfterSeconds is int seconds)
        {
            response.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.FromSeconds(seconds));
        }
        return response;
    }
}
