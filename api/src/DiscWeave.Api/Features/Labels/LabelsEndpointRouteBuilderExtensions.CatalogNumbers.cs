using DiscWeave.Api.Http;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Labels;

public static partial class LabelsEndpointRouteBuilderExtensions
{
    private const int MaxCatalogNumberLength = 256;

    private static void MapCatalogNumberEndpoints(RouteGroupBuilder group)
    {
        _ = group.MapPost("/{labelId:guid}/catalog-numbers", AddCatalogNumberAsync);
        _ = group.MapPost("/{labelId:guid}/catalog-numbers/undo", UndoCatalogNumberAsync);
    }

    private static Task<IResult> AddCatalogNumberAsync(Guid labelId, LabelCatalogNumberRequest request, DiscWeaveDbContext context,
        ICurrentCollection collection, CancellationToken cancellationToken)
    {
        return ChangeCatalogNumberAsync(new LabelId(labelId), request, context, collection, static (release, label, number, isRecorded) =>
        {
            if (!isRecorded)
            {
                ReleaseCatalogNumbers.Add(release, label, number);
            }

            return !isRecorded;
        }, cancellationToken);
    }

    private static Task<IResult> UndoCatalogNumberAsync(Guid labelId, LabelCatalogNumberRequest request, DiscWeaveDbContext context,
        ICurrentCollection collection, CancellationToken cancellationToken)
    {
        return ChangeCatalogNumberAsync(new LabelId(labelId), request, context, collection,
            static (release, label, number, _) => ReleaseCatalogNumbers.Remove(release, label, number), cancellationToken);
    }

    private static async Task<IResult> ChangeCatalogNumberAsync(LabelId labelId, LabelCatalogNumberRequest request, DiscWeaveDbContext context,
        ICurrentCollection collection, Func<Release, LabelId, string, bool, bool> change, CancellationToken cancellationToken)
    {
        string number = request.CatalogNumber?.Trim() ?? string.Empty;
        string key = LabelDiscogsCatalogMatcher.CatalogKey(number);
        if (key.Length == 0 || number.Length > MaxCatalogNumberLength || number.Any(char.IsControl))
        {
            return EndpointErrors.BadRequest("label.catalog_number_invalid", "Enter a catalog number of up to 256 characters");
        }

        Release? release = await context.Releases.Include(entity => entity.Labels).SingleOrDefaultAsync(
            entity => entity.CollectionId == collection.CollectionId && entity.Id == new ReleaseId(request.ReleaseId), cancellationToken);
        if (release is null || !release.Labels.Any(label => label.LabelId == labelId))
        {
            return EndpointErrors.NotFound("label.release_not_found", "Release was not found on this label");
        }

        try
        {
            bool isRecorded = LabelDiscogsCatalogMatcher.CatalogNumbers(release, labelId)
                .Any(value => LabelDiscogsCatalogMatcher.CatalogKey(value) == key);
            bool changed = change(release, labelId, number, isRecorded);
            _ = await context.SaveChangesAsync(cancellationToken);
            return Results.Ok(new LabelCatalogNumberResponse(changed, LabelDiscogsCatalogMatcher.CatalogNumbers(release, labelId)));
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(exception.Code, exception.Message);
        }
    }
}
