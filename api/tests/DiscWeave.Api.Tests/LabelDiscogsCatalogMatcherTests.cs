using DiscWeave.Api.Features.Labels;
using DiscWeave.Application.ExternalMetadata;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Credits;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;

namespace DiscWeave.Api.Tests;

public sealed class LabelDiscogsCatalogMatcherTests
{
    [Fact(DisplayName = "Only a matching Discogs release identity confirms an edition")]
    public void Only_a_matching_Discogs_release_identity_confirms_an_edition()
    {
        var collection = CollectionId.New();
        var release = Release.Create(collection, ReleaseId.New(), "Album");
        release.ReplaceExternalSources([ExternalSourceReference.Create("discogs", "release", "123", "https://www.discogs.com/release/123", DateTimeOffset.UtcNow)]);
        LabelDiscogsCatalogItemResponse[] result = LabelDiscogsCatalogMatcher.Match(LabelId.New(),
            [new("123", "ABC01", "Artist", "Album", 2000, "LP"), new("124", "ABC01", "Artist", "Album", 2000, "CD")], [release], [], [OwnedItem.Create(collection, OwnedItemId.New(), release.Id, OwnershipStatus.Wanted, DigitalFile.Create())], LabelMatchHints.None);
        Assert.True(result[0].Matches[0].Wanted);
        Assert.Equal("exact", result[0].MatchKind);
        Assert.Equal(release.Id.Value, Assert.Single(result[0].Matches).ReleaseId);
        Assert.False(result[0].Matches[0].InCollection);
        Assert.Equal("unmatched", result[1].MatchKind);
    }

    [Fact(DisplayName = "Catalog number normalization proposes matches without merging or crossing label boundaries")]
    public void Catalog_number_normalization_proposes_matches_without_merging_or_crossing_label_boundaries()
    {
        var collection = CollectionId.New();
        var label = LabelId.New();
        var release = Release.Create(collection, ReleaseId.New(), "Album");
        release.UpdateLabels(false, [ReleaseLabel.Create(label, Optional.From("abc 001"), false)]);
        var credit = Credit.Create(collection, CreditId.New(), CreditContributor.FromArtist(Person.Create(collection, ArtistId.New(), "Artist")), CreditTarget.ForRelease(release.Id), CreditRole.MainArtist);
        DiscogsLabelCatalogItem[] items = [new("123", "ABC001", "Artist", "Album", 2000, "LP"), new("124", "ABC002", "Artist", "Album", 2000, "LP")];
        LabelDiscogsCatalogItemResponse[] result = LabelDiscogsCatalogMatcher.Match(label, items, [release], [credit], [], LabelMatchHints.None);
        Assert.Equal("catalogNumber", result[0].MatchKind);
        Assert.Equal("otherNumber", result[1].MatchKind);
        Assert.Equal("abc 001", Assert.Single(Assert.Single(result[1].Matches).CatalogNumbers));
        Assert.Equal("unmatched", LabelDiscogsCatalogMatcher.Match(LabelId.New(), items, [release], [credit], [], LabelMatchHints.None)[0].MatchKind);
        Assert.Equal("catalogNumber", LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], LabelMatchHints.None)[0].MatchKind);
        Assert.Equal("unmatched", LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], LabelMatchHints.None)[1].MatchKind);
        Assert.Equal("abc 001", release.Labels[0].CatalogNumber.Match(value => value, () => ""));
    }

    [Fact(DisplayName = "Artist suffixes and explicitly various artist releases match by number, not as an edition")]
    public void Artist_suffixes_and_explicitly_various_artist_releases_match_by_number_not_as_an_edition()
    {
        var collection = CollectionId.New();
        var label = LabelId.New();
        var release = Release.Create(collection, ReleaseId.New(), "Album");
        release.UpdateLabels(false, [ReleaseLabel.Create(label, Optional.From("ABC001"), false)]);
        var artist = Person.Create(collection, ArtistId.New(), "Artist");
        var credit = Credit.Create(collection, CreditId.New(), CreditContributor.FromArtist(artist), CreditTarget.ForRelease(release.Id), CreditRole.MainArtist);
        DiscogsLabelCatalogItem[] items = [new("123", "ABC001", "Artist (2)", "Album", 2000, "LP")];
        Assert.Equal("catalogNumber", LabelDiscogsCatalogMatcher.Match(label, items, [release], [credit], [], LabelMatchHints.None)[0].MatchKind);
        release.UpdateArtistDisplay(true);
        DiscogsLabelCatalogItem[] various = [new("124", "ABC001", "Various", "Album", 2000, "LP")];
        Assert.Equal("catalogNumber", LabelDiscogsCatalogMatcher.Match(label, various, [release], [], [], LabelMatchHints.None)[0].MatchKind);
    }

    [Fact(DisplayName = "A release with an unrecorded number is offered but one marked as unnumbered is not")]
    public void A_release_with_an_unrecorded_number_is_offered_but_one_marked_as_unnumbered_is_not()
    {
        var collection = CollectionId.New();
        var label = LabelId.New();
        var release = Release.Create(collection, ReleaseId.New(), "Album");
        var credit = Credit.Create(collection, CreditId.New(), CreditContributor.FromArtist(Person.Create(collection, ArtistId.New(), "Artist")), CreditTarget.ForRelease(release.Id), CreditRole.MainArtist);
        DiscogsLabelCatalogItem[] items = [new("123", "ABC001", "Artist", "Album", 2000, "LP"), new("124", "none", "Artist", "Album", 2000, "CD")];
        release.UpdateLabels(false, [ReleaseLabel.Create(label, Optional.Missing<string>(), false)]);
        LabelDiscogsCatalogItemResponse[] unrecorded = LabelDiscogsCatalogMatcher.Match(label, items, [release], [credit], [], LabelMatchHints.None);
        Assert.Equal("otherNumber", unrecorded[0].MatchKind);
        Assert.Empty(Assert.Single(unrecorded[0].Matches).CatalogNumbers);
        Assert.Equal("unmatched", unrecorded[1].MatchKind);
        release.UpdateLabels(false, [ReleaseLabel.Create(label, Optional.Missing<string>(), true)]);
        Assert.Equal("unmatched", LabelDiscogsCatalogMatcher.Match(label, items, [release], [credit], [], LabelMatchHints.None)[0].MatchKind);
    }

    [Fact(DisplayName = "A various artists release matches a split by its number but is not offered another number")]
    public void A_various_artists_release_matches_a_split_by_its_number_but_is_not_offered_another_number()
    {
        var label = LabelId.New();
        var release = Release.Create(CollectionId.New(), ReleaseId.New(), "First / Second");
        release.UpdateLabels(false, [ReleaseLabel.Create(label, Optional.From("50LABEL#041"), false)]);
        release.UpdateArtistDisplay(true);
        DiscogsLabelCatalogItem[] items =
        [
            new("123", "50 LABEL 041", "Artist A / Artist B", "First / Second", 2015, "File"),
            new("124", "50 LABEL 042", "Artist A / Artist B", "First / Second", 2015, "File"),
            new("125", "50 LABEL 041", "Artist A / Artist B", "Third", 2015, "File")
        ];
        LabelDiscogsCatalogItemResponse[] result = LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], LabelMatchHints.None);
        Assert.Equal(["catalogNumber", "unmatched", "possible"], result.Select(item => item.MatchKind));
        Assert.Equal("unmatched", LabelDiscogsCatalogMatcher.Match(LabelId.New(), items, [release], [], [], LabelMatchHints.None)[0].MatchKind);
        release.UpdateLabels(false, [ReleaseLabel.Create(label, Optional.From("50LABEL#041"), false), ReleaseLabel.Create(label, Optional.From("50 LABEL 041"), false)]);
        LabelDiscogsCatalogItemResponse twoNumbers = LabelDiscogsCatalogMatcher.Match(label, items, [release], [], [], LabelMatchHints.None)[0];
        Assert.Equal("catalogNumber", twoNumbers.MatchKind);
        Assert.Equal(["50LABEL#041", "50 LABEL 041"], Assert.Single(twoNumbers.Matches).CatalogNumbers);
    }

    [Theory(DisplayName = "A split is offered another number only when the Discogs credit names the recorded artists and nobody else")]
    [InlineData("Phon.o / Paula Temple", true)]
    [InlineData("Paula Temple & Phon.o", true)]
    [InlineData("Phon.o (2) / Paula Temple (3)", true)]
    [InlineData("Phon.o (2), Paula Temple", true)]
    [InlineData("Phon.o Feat. Paula Temple", true)]
    [InlineData("Phon.o", true)]
    [InlineData("Phon.o / Someone Else", false)]
    [InlineData("Phon.o / Paula Temple / Someone Else", false)]
    [InlineData("Someone Else / Phon.o / Paula Temple", false)]
    public void A_split_is_offered_another_number_only_when_the_Discogs_credit_names_the_recorded_artists_and_nobody_else(string artist, bool matches)
    {
        var collection = CollectionId.New();
        var label = LabelId.New();
        var release = Release.Create(collection, ReleaseId.New(), "Split");
        release.UpdateLabels(false, [ReleaseLabel.Create(label, Optional.From("ABC001"), false)]);
        Credit[] credits =
        [
            Credit.Create(collection, CreditId.New(), CreditContributor.FromArtist(Person.Create(collection, ArtistId.New(), "Phon.o")), CreditTarget.ForRelease(release.Id), CreditRole.MainArtist),
            Credit.Create(collection, CreditId.New(), CreditContributor.FromArtist(Person.Create(collection, ArtistId.New(), "Paula Temple")), CreditTarget.ForRelease(release.Id), CreditRole.MainArtist)
        ];
        DiscogsLabelCatalogItem[] items = [new("123", "ABC001", artist, "Split", 2015, "File"), new("124", "ABC002", artist, "Split", 2015, "File")];
        LabelDiscogsCatalogItemResponse[] result = LabelDiscogsCatalogMatcher.Match(label, items, [release], credits, [], LabelMatchHints.None);
        Assert.Equal(matches ? ["catalogNumber", "otherNumber"] : ["catalogNumber", "unmatched"], result.Select(item => item.MatchKind));
    }

    [Theory(DisplayName = "Unknown catalog numbers do not become identifiers")]
    [InlineData("")]
    [InlineData("none")]
    [InlineData(" NONE ")]
    [InlineData("---")]
    public void Unknown_catalog_numbers_do_not_become_identifiers(string value)
    {
        Assert.Empty(LabelDiscogsCatalogMatcher.CatalogKey(value));
    }
}
