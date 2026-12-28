using DiscWeave.Application.ExternalMetadata;
using DiscWeave.Infrastructure.ExternalMetadata.Discogs;

namespace DiscWeave.Infrastructure.Tests;

public sealed partial class DiscogsExternalMetadataProviderTests
{
    [Fact(DisplayName = "Discogs index sub tracks make the tracklist incomplete")]
    public async Task Discogs_index_sub_tracks_make_the_tracklist_incomplete()
    {
        RecordingHttpMessageHandler handler = JsonHandler(
            // lang=json
            """
            {
              "id": 249504,
              "title": "Blue Monday",
              "uri": "/release/249504",
              "tracklist": [
                {
                  "type_": "index",
                  "title": "Movement",
                  "position": "A",
                  "sub_tracks": [
                    {
                      "type_": "track",
                      "title": "Part One",
                      "position": "A1",
                      "extraartists": [{ "id": 9, "name": "Remixer", "role": "Remix" }]
                    }
                  ]
                }
              ]
            }
            """);
        DiscogsExternalMetadataProvider provider =
            CreateProvider(handler);

        ExternalMetadataResult<ExternalMetadataReleaseDetail> result =
            await provider.GetReleaseAsync(
                new ExternalMetadataLookupQuery("249504"),
                CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.False(result.Value.TracklistComplete);
        Assert.Equal("Movement", Assert.Single(result.Value.Tracklist).Title);
        Assert.Equal("Movement", Assert.Single(result.Value.Credits).TrackTitle);
    }

    [Fact(DisplayName = "Discogs groups without a position give their sub tracks and credits")]
    public async Task Discogs_groups_without_a_position_give_their_sub_tracks_and_credits()
    {
        DiscogsExternalMetadataProvider provider = CreateProvider(JsonHandler(
            // lang=json
            """
            {
              "id": 249504,
              "title": "Blue Monday",
              "uri": "/release/249504",
              "tracklist": [
                {
                  "type_": "index",
                  "title": "Movement",
                  "position": "",
                  "artists": [{ "id": 7, "name": "New Order" }],
                  "sub_tracks": [
                    { "type_": "track", "title": "Part One", "position": "1" },
                    {
                      "type_": "track",
                      "title": "Part Two",
                      "position": "2",
                      "artists": [{ "id": 8, "name": "Guest" }],
                      "extraartists": [{ "id": 9, "name": "Remixer", "role": "Remix" }]
                    }
                  ]
                }
              ]
            }
            """));

        ExternalMetadataResult<ExternalMetadataReleaseDetail> result =
            await provider.GetReleaseAsync(new ExternalMetadataLookupQuery("249504"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(["Part One", "Part Two"], result.Value.Tracklist.Select(track => track.Title));
        Assert.Equal(["New Order", "Guest"], result.Value.Tracklist.SelectMany(track => track.Artists));
        Assert.Equal("Part Two", Assert.Single(result.Value.Credits).TrackTitle);
    }
}
