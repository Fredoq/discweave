using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;

namespace DiscWeave.Domain.Catalog;

public static class ReleaseCatalogNumbers
{
    /// <summary>
    /// Records one more catalog number for a label the release already has. A label entry without a recorded
    /// number is filled in; otherwise the number goes last, so the first number keeps naming files.
    /// </summary>
    public static void Add(Release release, LabelId labelId, string catalogNumber)
    {
        ArgumentNullException.ThrowIfNull(release);

        List<ReleaseLabel> labels = CopyLabels(release);
        if (!labels.Exists(label => label.LabelId == labelId))
        {
            throw new DomainException("release_label.not_on_release", "Release is not on this label");
        }

        if (labels.Exists(label => label.LabelId == labelId && label.HasNoCatalogNumber))
        {
            throw new DomainException("release_label.catalog_number_conflict", "Release is marked as having no catalog number on this label");
        }

        var added = ReleaseLabel.Create(labelId, Optional.From(catalogNumber), false);
        int unrecorded = labels.FindIndex(label => label.LabelId == labelId && label.CatalogNumber is not { HasValue: true } && !label.HasNoCatalogNumber);
        if (unrecorded >= 0)
        {
            labels[unrecorded] = added;
        }
        else
        {
            labels.Add(added);
        }

        release.UpdateLabels(release.IsNotOnLabel, labels);
    }

    /// <summary>Removes one catalog number, if recorded, and keeps the release on the label.</summary>
    public static bool Remove(Release release, LabelId labelId, string catalogNumber)
    {
        ArgumentNullException.ThrowIfNull(release);

        string key = ReleaseLabel.Create(labelId, Optional.From(catalogNumber), false).Key;
        List<ReleaseLabel> labels = CopyLabels(release);
        int index = labels.FindIndex(label => label.Key == key);
        if (index < 0)
        {
            return false;
        }

        if (labels.Count(label => label.LabelId == labelId) > 1)
        {
            labels.RemoveAt(index);
        }
        else
        {
            labels[index] = ReleaseLabel.Create(labelId, Optional.Missing<string>(), false);
        }

        release.UpdateLabels(release.IsNotOnLabel, labels);
        return true;
    }

    // Labels are read back in insertion order, so every entry is recreated to keep that order when one changes.
    // An unrecorded number is materialized from storage as null rather than as a missing value.
    private static List<ReleaseLabel> CopyLabels(Release release)
    {
        return [.. release.Labels.Select(label => ReleaseLabel.Create(
            label.LabelId, label.CatalogNumber ?? Optional.Missing<string>(), label.HasNoCatalogNumber))];
    }
}
