using System.Security.Cryptography;
using System.Text.Json;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace DiscWeave.Api.Features.Tracks;

internal static class TrackMergeSnapshot
{
    public static string Create(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        TrackMergeRequest request,
        IReadOnlyList<TrackResponse> records)
    {
        // Hash mapped values, including owned rows, shadow keys and complex values.
        // A new dependency or changed review input therefore invalidates confirmation.
        // Hash each row on its own: one combined payload outgrows memory on large collections.
        string[] rows = [.. context.ChangeTracker.Entries().Select(entry => Hash(new
        {
            Type = entry.Metadata.Name,
            Values = Properties(entry.Properties, entry.ComplexProperties).OrderBy(pair => pair.Key, StringComparer.Ordinal)
        })).Order(StringComparer.Ordinal)];
        return Hash(new
        {
            Collection = collectionId.Value,
            request.KeeperTrackId,
            Duplicates = request.DuplicateTrackIds.Order(),
            Rows = rows,
            Records = records
        });
    }

    private static string Hash<T>(T value)
    {
        return Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(value)));
    }

    private static IEnumerable<KeyValuePair<string, object?>> Properties(
        IEnumerable<PropertyEntry> properties,
        IEnumerable<ComplexPropertyEntry> complexes,
        string prefix = "")
    {
        foreach (PropertyEntry property in properties)
        {
            ValueConverter? converter = property.Metadata.GetTypeMapping().Converter;
            object? value = converter is null ? property.CurrentValue : converter.ConvertToProvider(property.CurrentValue);
            yield return new KeyValuePair<string, object?>(prefix + property.Metadata.Name, value);
        }

        foreach (ComplexPropertyEntry complex in complexes)
        {
            foreach (KeyValuePair<string, object?> value in Properties(complex.Properties, complex.ComplexProperties, prefix + complex.Metadata.Name + "."))
            {
                yield return value;
            }
        }
    }
}
