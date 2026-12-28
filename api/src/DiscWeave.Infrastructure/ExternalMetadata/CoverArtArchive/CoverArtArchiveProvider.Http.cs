using System.Net;

namespace DiscWeave.Infrastructure.ExternalMetadata.CoverArtArchive;

public sealed partial class CoverArtArchiveProvider
{
    private async Task<byte[]> ReadBytesAsync(Uri uri, int limit, CancellationToken token)
    {
        int redirects = 0;
        int busyRetries = 0;
        while (true)
        {
            CoverArtworkTransport.ValidateUri(uri);
            using var request = new HttpRequestMessage(HttpMethod.Get, uri);
            _ = request.Headers.UserAgent.TryParseAdd(MusicBrainz.MusicBrainzUserAgent.Build(_options));
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            Task<HttpResponseMessage> Send(CancellationToken cancellationToken)
            {
                cancellationToken.ThrowIfCancellationRequested();
                timeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(_options.TimeoutSeconds, 1, 30)));
                return _client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            }
            using HttpResponseMessage response = uri.Host.Equals("musicbrainz.org", StringComparison.OrdinalIgnoreCase)
                ? await _gate.SendAsync(Send, token).ConfigureAwait(false)
                : await Send(token).ConfigureAwait(false);
            if (IsRedirect(response.StatusCode))
            {
                uri = RedirectDestination(response, uri);
                if (++redirects > 4)
                {
                    throw Error("unsafe_redirect", "The artwork provider returned too many redirects");
                }
                continue;
            }
            if (IsBusy(response.StatusCode))
            {
                TimeSpan delay = BusyRetryDelay(response, uri, busyRetries++);
                await Task.Delay(delay, _time, token).ConfigureAwait(false);
                continue;
            }
            ValidateStatus(response);
            return await ReadBoundedBodyAsync(response.Content, limit, timeout.Token).ConfigureAwait(false);
        }
    }

    private static bool IsBusy(HttpStatusCode status)
    {
        return status is HttpStatusCode.TooManyRequests or HttpStatusCode.ServiceUnavailable;
    }

    private TimeSpan BusyRetryDelay(HttpResponseMessage response, Uri uri, int retry)
    {
        TimeSpan? requested = response.Headers.RetryAfter?.Delta
            ?? (response.Headers.RetryAfter?.Date is DateTimeOffset date ? date - _time.GetUtcNow() : null);
        var delay = TimeSpan.FromSeconds(Math.Clamp(requested?.TotalSeconds ?? (retry + 1), 1, 60));
        if (uri.Host.Equals("musicbrainz.org", StringComparison.OrdinalIgnoreCase))
        {
            // Other MusicBrainz operations share the gate and must back off too.
            _gate.Defer(delay);
        }
        bool giveUp = retry >= _options.MaxRetries || requested > TimeSpan.FromSeconds(_options.MaxRetryAfterSeconds);
        return giveUp
            ? throw Error("busy", $"{ServiceName(uri)} is overloaded or limiting requests right now")
            : delay;
    }

    private static string ServiceName(Uri uri)
    {
        return uri.IdnHost.ToUpperInvariant() switch
        {
            "MUSICBRAINZ.ORG" => "MusicBrainz",
            "COVERARTARCHIVE.ORG" => "Cover Art Archive",
            _ => "Internet Archive"
        };
    }

    private static bool IsRedirect(HttpStatusCode status)
    {
        return status is HttpStatusCode.MovedPermanently or HttpStatusCode.Redirect
            or HttpStatusCode.TemporaryRedirect or HttpStatusCode.PermanentRedirect or HttpStatusCode.SeeOther;
    }

    private static Uri RedirectDestination(HttpResponseMessage response, Uri current)
    {
        Uri location = response.Headers.Location ?? throw Error("unsafe_redirect", "The artwork provider returned an invalid redirect");
        Uri destination = location.IsAbsoluteUri ? location : new Uri(current, location);
        // Validate before following, including the final disallowed redirect.
        CoverArtworkTransport.ValidateUri(destination);
        return destination;
    }

    private static void ValidateStatus(HttpResponseMessage response)
    {
        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            throw Error("not_found", "No cover artwork is available for this edition");
        }
        if (!response.IsSuccessStatusCode)
        {
            throw Error("unavailable", "The artwork provider is unavailable");
        }
    }

    private static async Task<byte[]> ReadBoundedBodyAsync(HttpContent content, int limit, CancellationToken token)
    {
        if (content.Headers.ContentLength > limit)
        {
            throw Error("too_large", "The artwork provider response exceeds the size limit");
        }
        await using Stream input = await content.ReadAsStreamAsync(token).ConfigureAwait(false);
        using var output = new MemoryStream();
        byte[] buffer = new byte[16 * 1024];
        int read;
        while ((read = await input.ReadAsync(buffer, token).ConfigureAwait(false)) > 0)
        {
            if (output.Length + read > limit)
            {
                throw Error("too_large", "The artwork provider response exceeds the size limit");
            }
            await output.WriteAsync(buffer.AsMemory(0, read), token).ConfigureAwait(false);
        }
        return output.ToArray();
    }
}
