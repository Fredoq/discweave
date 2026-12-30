using DiscWeave.Api.Features.Labels;
using DiscWeave.Application.ExternalMetadata;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;

namespace DiscWeave.Api.Tests;

public sealed class LabelPossibleMatchTests
{
    [Theory(DisplayName = "The number is split after the longest label prefix that a digit follows")]
    [InlineData("50WEAPONS#008", "50WEAPONS", "8")]
    [InlineData("50WEAPONS008DGTL", "50WEAPONS", "8")]
    [InlineData("50 WEAPONS 041", "50WEAPONS", "41")]
    [InlineData("50WEAPONSCD03", "50WEAPONSCD", "3")]
    [InlineData("MP3 LABEL 07", "MP3LABEL", "7")]
    [InlineData("GROOVE 141", "GROOVE", "141")]
    public void The_number_is_split_after_the_longest_label_prefix_that_a_digit_follows(string value, string prefix, string number)
    {
        var result = LabelCatalogNumberBase.Find(value, ["50WEAPONS", "50WEAPONSCD", "MP3 LABEL"]);
        Assert.Equal(prefix, result?.Prefix);
        Assert.Equal(number, result?.Number);
    }

    [Theory(DisplayName = "A number that cannot be split safely has no base")]
    [InlineData("ABC2011A04")]
    [InlineData("MP3 LABEL 07")]
    [InlineData("001")]
    [InlineData("none")]
    [InlineData("")]
    public void A_number_that_cannot_be_split_safely_has_no_base(string value)
    {
        Assert.Null(LabelCatalogNumberBase.Find(value, []));
    }

    [Theory(DisplayName = "A shared number base needs a similar title or artist")]
    [InlineData("50WEAPONS#008", "Separat / Izolat", "Cosmin TRG", "50WEAPONS008DGTL", "Separat / Izolat EP", "Someone", "possible")]
    [InlineData("50WEAPONS04DGTL", "Art & Cash", "Modeselektor", "50WEAPONS#004", "Art & Cash (Bok Bok & Roska Remixes)", "Modeselektor", "possible")]
    [InlineData("50WEAPONS034DGTL", "Other", "Laurent Garnier", "50WEAPONS034", "AF 4302 EP", "Garnier*", "possible")]
    [InlineData("50 WEAPONS050", "Trees", "Modeselektor", "50WEAPONS#050", "Trees / 50 Trees", "Modeselektor & Paul St. Hilaire / Modeselektor", "catalogNumber")]
    [InlineData("50WEAPONS#003", "Another EP", "Someone", "50WEAPONS03CD", "Simulat EP", "Cosmin TRG", "unmatched")]
    [InlineData("50WEAPONSCD08", "The Killer Live", "Shed", "50WEAPONS008", "The Killer", "Shed", "unmatched")]
    [InlineData("50WEAPONS#009", "Separat", "Cosmin TRG", "50WEAPONS008DGTL", "Separat / Izolat", "Cosmin TRG", "unmatched")]
    public void A_shared_number_base_needs_a_similar_title_or_artist(string recordedNumber, string recordedTitle, string recordedArtist,
        string number, string title, string artist, string expected)
    {
        var collection = CollectionId.New();
        var label = LabelId.New();
        Release release = Recorded(collection, label, recordedTitle, recordedNumber);
        var credit = Credit.Create(collection, CreditId.New(), CreditContributor.FromArtist(Person.Create(collection, ArtistId.New(), recordedArtist)), CreditTarget.ForRelease(release.Id), CreditRole.MainArtist);
        LabelDiscogsCatalogItemResponse result = Assert.Single(LabelDiscogsCatalogMatcher.Match(label,
            [new DiscogsLabelCatalogItem("1", number, artist, title, 2011, "File")], [release], [credit], [], new LabelMatchHints(["50WEAPONS", "50WEAPONSCD"], new HashSet<ConfirmedDiscogsMatch>())));
        Assert.Equal(expected, result.MatchKind);
        Assert.Equal(expected == "unmatched" ? 0 : 1, result.Matches.Count);
    }

    [Fact(DisplayName = "A various artists release needs a similar title and is settled by adding the number")]
    public void A_various_artists_release_needs_a_similar_title_and_is_settled_by_adding_the_number()
    {
        var label = LabelId.New();
        Release release = Recorded(CollectionId.New(), label, "Albert / 1162", "50WEAPONS#010");
        release.UpdateArtistDisplay(true);
        DiscogsLabelCatalogItem[] items =
        [
            new("1", "50WEAPONS010DGTL", "Anstam / Phon.o", "Albert / II62", 2011, "File"),
            new("2", "50WEAPONS010DGTL", "Various", "Something Else", 2011, "File")
        ];
        Assert.Equal(["possible", "unmatched"], LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], LabelMatchHints.None).Select(item => item.MatchKind));

        ReleaseCatalogNumbers.Add(release, label, "50WEAPONS010DGTL");
        Assert.Equal(["catalogNumber", "possible"], LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], LabelMatchHints.None).Select(item => item.MatchKind));
    }

    [Fact(DisplayName = "The same number on the label is a possible match whatever the wording until the collector confirms it")]
    public void The_same_number_on_the_label_is_a_possible_match_whatever_the_wording_until_the_collector_confirms_it()
    {
        var label = LabelId.New();
        Release release = Recorded(CollectionId.New(), label, "Dustified", "50WEAPONS RMX 07");
        release.UpdateArtistDisplay(true);
        DiscogsLabelCatalogItem[] items =
        [
            new("1", "50WEAPONSRMX07", "Anstam", "The Remixes: Moderat / Siriusmo", 2013, "Vinyl"),
            new("2", "50WEAPONSRMX07DGTL", "Anstam", "The Remixes: Moderat / Siriusmo", 2013, "File")
        ];
        Assert.Equal(["possible", "unmatched"], LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], LabelMatchHints.None).Select(item => item.MatchKind));
        Assert.Equal("unmatched", LabelDiscogsCatalogMatcher.Match(LabelId.New(), items, [release], [], [], LabelMatchHints.None)[0].MatchKind);

        LabelMatchHints confirmed = new([], new HashSet<ConfirmedDiscogsMatch> { new("1", release.Id.Value) });
        Assert.Equal(["catalogNumber", "unmatched"], LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], confirmed).Select(item => item.MatchKind));
    }

    [Fact(DisplayName = "A release that cannot take another number is not a possible match")]
    public void A_release_that_cannot_take_another_number_is_not_a_possible_match()
    {
        var label = LabelId.New();
        Release release = Recorded(CollectionId.New(), label, "Album", "ABC001");
        DiscogsLabelCatalogItem[] items = [new("1", "ABC001DGTL", "Artist", "Album EP", 2011, "File")];
        Assert.Equal("possible", LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], LabelMatchHints.None)[0].MatchKind);
        release.UpdateLabels(false, [ReleaseLabel.Create(label, Optional.From("ABC001"), false), ReleaseLabel.Create(label, Optional.Missing<string>(), true)]);
        Assert.Equal("unmatched", LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], LabelMatchHints.None)[0].MatchKind);
    }

    private static Release Recorded(CollectionId collection, LabelId label, string title, string catalogNumber)
    {
        var release = Release.Create(collection, ReleaseId.New(), title);
        release.UpdateLabels(false, [ReleaseLabel.Create(label, Optional.From(catalogNumber), false)]);
        return release;
    }
}
