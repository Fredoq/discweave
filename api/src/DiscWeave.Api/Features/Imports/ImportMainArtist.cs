using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Api.Features.Imports;

/// <summary>
/// One main artist of a draft or catalog track. A selected or catalog artist has one
/// ID; a typed name has the IDs of every collection artist with exactly that name.
/// </summary>
internal sealed record ImportMainArtist(string Name, string NameKey, IReadOnlySet<ArtistId> Ids)
{
    public bool IsSameAs(ImportMainArtist other)
    {
        return Ids.Count == 0 && other.Ids.Count == 0
            ? NameKey == other.NameKey
            : Ids.Overlaps(other.Ids);
    }
}
