using DiscWeave.Api.Features.ExternalMetadata;
using DiscWeave.Application.ExternalMetadata;

namespace DiscWeave.Api.Tests;

public sealed class ReleaseRemixerPlacementTests
{
    private static readonly string[] Titles = ["Song (Axwell & NEW_ID Remix)", "Song (Axwell & NEW_ID WTP Mix)", "Finished"];

    [Theory(DisplayName = "A release-level remixer goes to listed tracks, then to titles that name it, then to the release")]
    [InlineData("NEW_ID", "Remix", null, null, "1,2")]
    [InlineData("Axwell", "Producer, Remix [Additional]", null, null, "1,2")]
    [InlineData("Axel Hedfors", "Remix", null, "Axwell", "1,2")]
    [InlineData("Axwell", "Remix", "2 to 3", null, "2,3")]
    [InlineData("Shed", "Remix", "1, 3", null, "1,3")]
    [InlineData("Axwell", "Remix", "9", null, "1,2")]
    [InlineData("Shed", "Remix", null, null, "release")]
    [InlineData("Axwell", "Producer", null, null, "")]
    public void Release_level_remixer_is_placed(string name, string role, string? tracks, string? creditedAs, string expected)
    {
        ExternalMetadataReleaseDraftResponse draft = Draft(
            new ExternalMetadataReleaseCredit(name, role, null, null, null, tracks, creditedAs));

        IEnumerable<string> places = draft.Tracklist
            .Where(track => track.ArtistCredits.Any(credit => credit.Name == name))
            .Select(track => $"{track.Position}")
            .Concat(draft.ArtistCredits.Where(credit => credit.Name == name).Select(_ => "release"));
        Assert.Equal(expected, string.Join(",", places));
        Assert.All(draft.Tracklist.SelectMany(track => track.ArtistCredits), credit => Assert.Equal("Remix", credit.Role));
    }

    [Fact(DisplayName = "A remixer already credited on the track is not added twice")]
    public void Remixer_already_credited_on_the_track_is_not_added_twice()
    {
        ExternalMetadataReleaseDraftResponse draft = Draft(
            new ExternalMetadataReleaseCredit("Axwell", "Remix", null, null),
            new ExternalMetadataReleaseCredit("Axwell", "Remix", Titles[0], "1"));

        Assert.All(draft.Tracklist.Take(2), track => Assert.Single(track.ArtistCredits));
        _ = Assert.Single(draft.ArtistCredits);
    }

    [Theory(DisplayName = "One artist with two remix roles is one remixer")]
    [InlineData("Shed", 1, 0)]
    [InlineData("Axwell", 0, 1)]
    public void One_artist_with_two_remix_roles_is_one_remixer(string name, int onRelease, int onFirstTrack)
    {
        ExternalMetadataReleaseDraftResponse draft = Draft(
            new ExternalMetadataReleaseCredit(name, "Remix", null, null),
            new ExternalMetadataReleaseCredit(name, "Remix [Additional]", null, null));

        Assert.Equal(onRelease, draft.ArtistCredits.Count(credit => credit.Name == name));
        Assert.Equal(onFirstTrack, draft.Tracklist[0].ArtistCredits.Count);
    }

    [Fact(DisplayName = "A remixer without a track is left out of a release without main artists")]
    public void Remixer_is_not_the_only_release_artist()
    {
        Assert.Empty(Draft([], new ExternalMetadataReleaseCredit("Shed", "Remix", null, null)).ArtistCredits);
    }

    private static ExternalMetadataReleaseDraftResponse Draft(params ExternalMetadataReleaseCredit[] credits)
    {
        return Draft(["Mutiny"], credits);
    }

    private static ExternalMetadataReleaseDraftResponse Draft(string[] artists, params ExternalMetadataReleaseCredit[] credits)
    {
        return ExternalMetadataReleaseEndpointRouteBuilderExtensions.ToDraftResponse(new ExternalMetadataReleaseDetail(
            new ExternalMetadataSource("discogs", "release", "1", "https://www.discogs.com/release/1", "Discogs"),
            "Song", artists, 2014, null, [], [], null, [],
            [.. Titles.Select((title, index) => new ExternalMetadataReleaseTrack(title, $"{index + 1}", null, [], null, null))],
            [], null, [], credits));
    }
}
