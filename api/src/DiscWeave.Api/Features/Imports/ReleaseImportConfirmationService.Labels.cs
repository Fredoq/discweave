using DiscWeave.Api.Features.Labels;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public sealed partial class ReleaseImportConfirmationService
{
    private async Task<IReadOnlyList<ReleaseLabel>> ResolveLabelsAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportDraft draft,
        CancellationToken cancellationToken)
    {
        if (draft.NotOnLabel)
        {
            return [];
        }

        if (draft.Labels.Count > 0)
        {
            return await ResolveDraftLabelsAsync(context, collectionId, draft, cancellationToken);
        }

        if (string.IsNullOrWhiteSpace(draft.LabelName))
        {
            return [];
        }

        Label? label = await FindLabelByNameAsync(context, collectionId, draft.LabelName, cancellationToken);
        if (label is null)
        {
            label = Label.Create(collectionId, LabelId.New(), draft.LabelName);
            _ = context.Labels.Add(label);
        }

        return
        [
            ReleaseLabel.Create(
                label.Id,
                string.IsNullOrWhiteSpace(draft.CatalogNumber) ? Optional.Missing<string>() : Optional.From(draft.CatalogNumber),
                hasNoCatalogNumber: string.IsNullOrWhiteSpace(draft.CatalogNumber))
        ];
    }

    private async Task<IReadOnlyList<ReleaseLabel>> ResolveDraftLabelsAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportDraft draft,
        CancellationToken cancellationToken)
    {
        if (draft.NotOnLabel || draft.Labels.Count == 0)
        {
            return [];
        }

        List<ReleaseLabel> labels = [];
        var cache = new ImportLabelResolutionCache();
        foreach (ReleaseImportLabel labelRequest in draft.Labels)
        {
            Label label = await ResolveImportLabelAsync(context, collectionId, labelRequest, cache, cancellationToken);
            labels.Add(ReleaseLabel.Create(
                label.Id,
                string.IsNullOrWhiteSpace(labelRequest.CatalogNumber) ? Optional.Missing<string>() : Optional.From(labelRequest.CatalogNumber),
                labelRequest.HasNoCatalogNumber));
        }

        return labels;
    }

    private static async Task<Label?> FindLabelByNameAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        string name,
        CancellationToken cancellationToken)
    {
        string nameKey = LabelName.NormalizeKey(name);
        return await context.Labels.SingleOrDefaultAsync(
            label => label.CollectionId == collectionId && label.NameKey == nameKey,
            cancellationToken);
    }

    // Resolution order: explicit collection label, Discogs label link, exact name, new label.
    private async Task<Label> ResolveImportLabelAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        ReleaseImportLabel labelRequest,
        ImportLabelResolutionCache cache,
        CancellationToken cancellationToken)
    {
        if (labelRequest.LabelId is { } labelId)
        {
            Label? existing = await context.Labels.SingleOrDefaultAsync(
                label => label.CollectionId == collectionId && label.Id == new LabelId(labelId),
                cancellationToken);

            return existing ?? throw new DomainException("release_import.label_conflict", "Release import label does not exist");
        }

        string? discogsLabelId = string.IsNullOrWhiteSpace(labelRequest.DiscogsLabelId) ? null : labelRequest.DiscogsLabelId.Trim();
        string linkedCacheKey = LinkedLabelCacheKey(discogsLabelId, labelRequest.Name);
        if (discogsLabelId is not null)
        {
            if (cache.ByDiscogsLabelId.TryGetValue(linkedCacheKey, out Label? cachedLinkedLabel))
            {
                return cachedLinkedLabel;
            }

            Label? linkedLabel = await FindLabelByDiscogsLinkAsync(
                context,
                collectionId,
                discogsLabelId,
                labelRequest.Name,
                cancellationToken);
            if (linkedLabel is not null)
            {
                cache.ByDiscogsLabelId[linkedCacheKey] = linkedLabel;
                return linkedLabel;
            }
        }

        if (string.IsNullOrWhiteSpace(labelRequest.Name))
        {
            throw new DomainException("release_import.label_name_required", "Release import label name is required");
        }

        string nameKey = LabelName.NormalizeKey(labelRequest.Name);
        if (cache.ByNameKey.TryGetValue(nameKey, out Label? cachedLabel))
        {
            return cachedLabel;
        }

        Label? label = await FindLabelByNameAsync(context, collectionId, labelRequest.Name, cancellationToken);
        if (label is not null)
        {
            cache.ByNameKey[nameKey] = label;
            return label;
        }

        label = Label.Create(collectionId, LabelId.New(), labelRequest.Name);
        cache.ByNameKey[nameKey] = label;
        _ = context.Labels.Add(label);
        if (discogsLabelId is not null)
        {
            cache.ByDiscogsLabelId[linkedCacheKey] = label;
            await LinkNewLabelToDiscogsAsync(collectionId, label, discogsLabelId, labelRequest.Name, cancellationToken);
        }

        return label;
    }

    // Several collection labels can share one Discogs link; the requested name picks among them.
    private static string LinkedLabelCacheKey(string? discogsLabelId, string? requestedName)
    {
        if (discogsLabelId is null)
        {
            return string.Empty;
        }

        return string.IsNullOrWhiteSpace(requestedName)
            ? discogsLabelId
            : discogsLabelId + "\n" + LabelName.NormalizeKey(requestedName);
    }

    private async Task<Label?> FindLabelByDiscogsLinkAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        string discogsLabelId,
        string? requestedName,
        CancellationToken cancellationToken)
    {
        IReadOnlyList<LabelId> linkedIds = await _labelDiscogsPreferences.FindLabelIdsByDiscogsLabelIdAsync(
            collectionId,
            discogsLabelId,
            cancellationToken);
        if (linkedIds.Count == 0)
        {
            return null;
        }

        List<Label> linkedLabels = await context.Labels
            .Where(label => label.CollectionId == collectionId && linkedIds.Contains(label.Id))
            .ToListAsync(cancellationToken);
        if (linkedLabels.Count <= 1)
        {
            return linkedLabels.SingleOrDefault();
        }

        string? requestedNameKey = string.IsNullOrWhiteSpace(requestedName) ? null : LabelName.NormalizeKey(requestedName);
        return linkedLabels
            .OrderByDescending(label => requestedNameKey is not null && label.NameKey == requestedNameKey)
            .ThenBy(label => label.NameKey, StringComparer.Ordinal)
            .ThenBy(label => label.Id.Value)
            .First();
    }

    private async Task LinkNewLabelToDiscogsAsync(
        CollectionId collectionId,
        Label label,
        string discogsLabelId,
        string discogsLabelName,
        CancellationToken cancellationToken)
    {
        var preferences = new LabelDiscogsPreferences(discogsLabelId, discogsLabelName.Trim(), []);
        if (!LabelDiscogsPreferencesStore.IsValid(preferences))
        {
            return;
        }

        await _labelDiscogsPreferences.SaveAsync(collectionId, label.Id, preferences, cancellationToken);
    }

    private sealed class ImportLabelResolutionCache
    {
        public Dictionary<string, Label> ByNameKey { get; } = new(StringComparer.Ordinal);

        public Dictionary<string, Label> ByDiscogsLabelId { get; } = new(StringComparer.Ordinal);
    }
}
