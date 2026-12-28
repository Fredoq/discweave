using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;

namespace DiscWeave.Domain.Tests.Catalog;

public sealed partial class CatalogModelTests
{
    [Fact]
    public void Release_allows_one_label_with_multiple_catalog_numbers()
    {
        var labelId = LabelId.New();
        var release = Release.Create(CollectionId.New(), ReleaseId.New(), "Adventures Beyond The Ultraworld");

        release.UpdateLabels(
            false,
            [
                ReleaseLabel.Create(labelId, Optional.From("BLRDCD 5"), false),
                ReleaseLabel.Create(labelId, Optional.From("847963. 2"), false)
            ]);

        Assert.Equal(2, release.Labels.Count);
    }

    [Fact]
    public void Release_rejects_duplicate_label_catalog_number_rows()
    {
        var labelId = LabelId.New();
        var release = Release.Create(CollectionId.New(), ReleaseId.New(), "Adventures Beyond The Ultraworld");

        DomainException exception = Assert.Throws<DomainException>(() =>
            release.UpdateLabels(
                false,
                [
                    ReleaseLabel.Create(labelId, Optional.From(" BLRDCD 5 "), false),
                    ReleaseLabel.Create(labelId, Optional.From("BLRDCD 5"), false)
                ]));

        Assert.Equal("release_label.duplicate", exception.Code);
    }

    [Fact]
    public void Added_catalog_number_goes_last_and_can_be_removed()
    {
        var labelId = LabelId.New();
        var coLabelId = LabelId.New();
        var release = Release.Create(CollectionId.New(), ReleaseId.New(), "Transistor Rhythm");
        release.UpdateLabels(false,
        [
            ReleaseLabel.Create(labelId, Optional.From("50WEAPONS06"), false),
            ReleaseLabel.Create(coLabelId, Optional.Missing<string>(), false)
        ]);

        ReleaseCatalogNumbers.Add(release, labelId, "50WCD06");
        Assert.Equal(["50WEAPONS06", "", "50WCD06"], Numbers(release));

        Assert.True(ReleaseCatalogNumbers.Remove(release, labelId, "50WCD06"));
        Assert.Equal(["50WEAPONS06", ""], Numbers(release));
        Assert.False(ReleaseCatalogNumbers.Remove(release, labelId, "50WCD06"));
        Assert.Equal(2, release.Labels.Count);
    }

    [Fact]
    public void Added_catalog_number_fills_an_unrecorded_entry_in_place()
    {
        var labelId = LabelId.New();
        var release = Release.Create(CollectionId.New(), ReleaseId.New(), "Album");
        release.UpdateLabels(false,
        [
            ReleaseLabel.Create(labelId, Optional.Missing<string>(), false),
            ReleaseLabel.Create(LabelId.New(), Optional.From("CO 1"), false)
        ]);

        ReleaseCatalogNumbers.Add(release, labelId, "ABC 1");
        Assert.Equal(["ABC 1", "CO 1"], Numbers(release));

        Assert.True(ReleaseCatalogNumbers.Remove(release, labelId, "ABC 1"));
        Assert.Equal(["", "CO 1"], Numbers(release));
        Assert.Equal(labelId, release.Labels[0].LabelId);
        Assert.False(release.Labels[0].HasNoCatalogNumber);
    }

    [Fact]
    public void Catalog_number_cannot_be_added_for_a_label_the_release_is_not_on()
    {
        var release = Release.Create(CollectionId.New(), ReleaseId.New(), "Album");

        DomainException exception = Assert.Throws<DomainException>(() => ReleaseCatalogNumbers.Add(release, LabelId.New(), "ABC 1"));

        Assert.Equal("release_label.not_on_release", exception.Code);
    }

    [Fact]
    public void Catalog_number_cannot_be_added_to_a_label_marked_as_unnumbered()
    {
        var labelId = LabelId.New();
        var release = Release.Create(CollectionId.New(), ReleaseId.New(), "Album");
        release.UpdateLabels(false, [ReleaseLabel.Create(labelId, Optional.Missing<string>(), true)]);

        DomainException exception = Assert.Throws<DomainException>(() => ReleaseCatalogNumbers.Add(release, labelId, "ABC 1"));

        Assert.Equal("release_label.catalog_number_conflict", exception.Code);
        Assert.True(Assert.Single(release.Labels).HasNoCatalogNumber);
    }

    private static string[] Numbers(Release release)
    {
        return [.. release.Labels.Select(label => label.CatalogNumber.Match(static value => value, static () => string.Empty))];
    }
}
