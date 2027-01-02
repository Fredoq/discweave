using System.Net;
using DiscWeave.Application.ExternalMetadata;
using DiscWeave.Infrastructure.ExternalMetadata.Discogs;
using Microsoft.Extensions.Options;

namespace DiscWeave.Infrastructure.Tests;

public sealed class DiscogsReleaseDetailMappingTests
{
    [Fact(DisplayName = "Release detail maps Discogs labels identifiers formats tracklist and credits")]
    public async Task Release_detail_maps_Discogs_labels_identifiers_formats_tracklist_and_credits()
    {
        RecordingHttpMessageHandler handler = JsonHandler(
            // lang=json
            """
            {
              "id": 249504,
              "title": "Blue Monday",
              "year": 1983,
              "released": "1983-03-07",
              "uri": "/release/249504-New-Order-Blue-Monday",
              "artists": [ { "name": "New Order" } ],
              "genres": [ "Electronic" ],
              "styles": [ "Synth-pop", "Leftfield" ],
              "labels": [ { "id": 8146, "name": "Factory", "catno": "FAC 73" } ],
              "formats": [ { "name": "Vinyl", "descriptions": [ "12\"", "Single" ] } ],
              "identifiers": [
                { "type": "Barcode", "value": "5016839200371" },
                { "type": "Matrix / Runout", "value": "FAC 73 A" }
              ],
              "extraartists": [ { "name": "Producer Name", "role": "Producer", "anv": "P. Name", "tracks": "A" } ],
              "tracklist": [
                {
                  "type_": "heading",
                  "position": "",
                  "title": "Orbit Compact Disc",
                  "duration": "53:14",
                  "extraartists": [ { "name": "Heading Credit", "role": "Design" } ]
                },
                {
                  "type_": "heading",
                  "position": "",
                  "title": "Side A",
                  "duration": ""
                },
                {
                  "type_": "track",
                  "position": "A",
                  "title": "Blue Monday",
                  "duration": "7:29",
                  "artists": [ { "name": "New Order" } ],
                  "extraartists": [ { "name": "Remixer Name", "role": "Remix" } ]
                }
              ]
            }
            """);
        DiscogsExternalMetadataProvider provider = CreateProvider(handler);

        ExternalMetadataResult<ExternalMetadataReleaseDetail> result =
            await provider.GetReleaseAsync(new ExternalMetadataLookupQuery("249504"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        HttpRequestMessage request = Assert.Single(handler.Requests);
        Assert.Equal("/releases/249504", request.RequestUri?.AbsolutePath);
        Assert.Equal("Blue Monday", result.Value.Title);
        Assert.Equal(1983, result.Value.Year);
        Assert.Equal(new DateOnly(1983, 3, 7), result.Value.ReleaseDate);
        Assert.Contains("New Order", result.Value.Artists);
        Assert.Equal(["Electronic", "Synth-pop", "Leftfield"], result.Value.Genres);
        Assert.Contains("Factory", result.Value.Labels);
        Assert.Contains("Vinyl", result.Value.Formats);
        Assert.Equal("single", result.Value.Type);
        Assert.Equal("FAC 73", result.Value.CatalogNumber);
        ExternalMetadataReleaseLabel label = Assert.Single(result.Value.LabelDetails);
        Assert.Equal("Factory", label.Name);
        Assert.Equal("FAC 73", label.CatalogNumber);
        Assert.Equal("8146", label.ExternalId);
        Assert.Contains(result.Value.Identifiers, identifier => identifier.Type == "Barcode" && identifier.Value == "5016839200371");
        ExternalMetadataReleaseTrack track = Assert.Single(result.Value.Tracklist);
        Assert.Equal("A", track.Position);
        Assert.Equal("Orbit Compact Disc", track.Disc);
        Assert.Equal("A", track.Side);
        Assert.Equal(TimeSpan.FromSeconds(449), track.Duration);
        Assert.Contains("New Order", track.Artists);
        Assert.Contains(result.Value.Credits, credit => credit.Name == "Producer Name" && credit.Role == "Producer" && credit.TrackTitle is null &&
            credit.Tracks == "A" && credit.CreditedAs == "P. Name");
        Assert.Contains(result.Value.Credits, credit => credit.Name == "Remixer Name" && credit.Role == "Remix" && credit.TrackTitle == "Blue Monday");
        Assert.DoesNotContain(result.Value.Credits, credit => credit.Name == "Heading Credit");
    }

    [Fact(DisplayName = "Release detail treats the Discogs none catalog number as no number")]
    public async Task Release_detail_treats_the_Discogs_none_catalog_number_as_no_number()
    {
        RecordingHttpMessageHandler handler = JsonHandler(
            // lang=json
            """
            {
              "id": 1,
              "title": "Oil of Every Pearl's Un-Insides",
              "artists": [ { "name": "Sophie" } ],
              "labels": [
                { "id": 1, "name": "Transgressive Records", "catno": "none" },
                { "id": 2, "name": "Future Classic", "catno": "None" }
              ],
              "tracklist": []
            }
            """);
        DiscogsExternalMetadataProvider provider = CreateProvider(handler);

        ExternalMetadataResult<ExternalMetadataReleaseDetail> result =
            await provider.GetReleaseAsync(new ExternalMetadataLookupQuery("1"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Null(result.Value.CatalogNumber);
        Assert.All(result.Value.LabelDetails, label => Assert.Null(label.CatalogNumber));
    }

    [Fact(DisplayName = "Release credits on a part of a positioned group list the group")]
    public async Task Release_credits_on_a_part_of_a_positioned_group_list_the_group()
    {
        DiscogsExternalMetadataProvider provider = CreateProvider(JsonHandler(
            // lang=json
            """
            {
              "id": 1,
              "title": "Medley",
              "artists": [ { "name": "Sophie" } ],
              "extraartists": [ { "name": "Shed", "role": "Remix", "tracks": "A1 to A2, B" } ],
              "tracklist": [
                {
                  "type_": "index", "position": "A", "title": "Medley",
                  "sub_tracks": [
                    { "type_": "track", "position": "A1", "title": "One" },
                    { "type_": "track", "position": "A2", "title": "Two" }
                  ]
                },
                { "type_": "track", "position": "B", "title": "Other" }
              ]
            }
            """));

        ExternalMetadataResult<ExternalMetadataReleaseDetail> result =
            await provider.GetReleaseAsync(new ExternalMetadataLookupQuery("1"), CancellationToken.None);

        Assert.Equal("A to A, B", Assert.Single(result.Value.Credits).Tracks);
    }

    private static DiscogsExternalMetadataProvider CreateProvider(RecordingHttpMessageHandler handler)
    {
        HttpClient httpClient = new(handler)
        {
            BaseAddress = new Uri("https://api.discogs.test")
        };

        return new DiscogsExternalMetadataProvider(
            httpClient,
            Options.Create(new DiscogsOptions
            {
                UserAgent = "DiscWeave.Tests/1.0",
                BaseUrl = "https://api.discogs.test",
                TimeoutSeconds = 10
            }),
            new FixedDiscogsAccessTokenProvider("test-token"));
    }

    private static RecordingHttpMessageHandler JsonHandler(string content)
    {
        return new RecordingHttpMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(content)
        });
    }
}
