using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Domain.Tests.Catalog;

public sealed class UntitledTrackTitleTests
{
    [Theory(DisplayName = "Only untitled placeholders count as tracks without a title")]
    [InlineData("Untitled", true, "")]
    [InlineData("  UNTITLED ", true, "")]
    [InlineData("[untitled]", true, "")]
    [InlineData("Untitled (Siriusmo Remix)", true, "(Siriusmo Remix)")]
    [InlineData("[untitled] (Siriusmo Remix)", true, "(Siriusmo Remix)")]
    [InlineData("Untitled (Remix (Part 2)) [Live]", true, "(Remix (Part 2)) [Live]")]
    [InlineData("Untitled 1", false, "")]
    [InlineData("Untitled Love", false, "")]
    [InlineData("Untitled (Part 1) Extended", false, "")]
    [InlineData("Blue Monday (Live)", false, "(Live)")]
    [InlineData("(Untitled)", false, "")]
    [InlineData("Untitled)", false, "")]
    public void Only_untitled_placeholders_count_as_tracks_without_a_title(string title, bool isPlaceholder, string versionText)
    {
        Assert.Equal(isPlaceholder, UntitledTrackTitle.IsPlaceholder(title));
        if (title != "(Untitled)")
        {
            Assert.Equal(versionText, UntitledTrackTitle.VersionText(title));
        }
    }

    [Fact(DisplayName = "The no title marker follows new text and keeps the written title")]
    public void The_no_title_marker_follows_new_text_and_keeps_the_written_title()
    {
        var track = Track.Create(CollectionId.New(), TrackId.New(), "Untitled (Siriusmo Remix)");
        Assert.True(track.HasNoTitle);
        Assert.Equal("Untitled (Siriusmo Remix)", track.Title);

        track.Rename("Untitled (Siriusmo Remix)", false);
        track.Rename("Untitled (Siriusmo Remix)");
        Assert.False(track.HasNoTitle);

        track.Rename("A1", true);
        Assert.True(track.HasNoTitle);
        Assert.Equal("A1", track.Title);
        Assert.True(track.WithDuration(TimeSpan.FromMinutes(3)).HasNoTitle);

        track.Rename("Real Name");
        Assert.False(track.HasNoTitle);
    }
}
