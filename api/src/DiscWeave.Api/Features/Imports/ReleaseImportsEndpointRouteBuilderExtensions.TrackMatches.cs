using DiscWeave.Api.Http;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportsEndpointRouteBuilderExtensions
{
    /// <summary>
    /// Finds collection tracks for a tracklist by the same rules as for import rows. The draft
    /// it builds for that is never saved. The answer keeps the order of the requested tracks.
    /// </summary>
    private static async Task<IResult> FindTrackMatchesAsync(
        TrackMatchesRequest request,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        CollectionId collectionId = currentCollection.CollectionId;
        if (HasMissingEntry(request.ArtistCredits) || HasMissingEntry(request.Tracks) ||
            request.Tracks?.Any(track => HasMissingEntry(track.ArtistCredits)) == true)
        {
            return EndpointErrors.BadRequest(
                "release_import.track_matches_invalid", "Tracks and artist credits cannot contain empty entries");
        }

        try
        {
            var draft = ReleaseImportDraft.CreateLocalFiles(
                collectionId, ReleaseImportSessionId.New(), ReleaseImportDraftId.New(), "/", string.Empty);
            draft.UpdateEditableFields(new ReleaseImportDraftEditableFields(
                "Tracklist",
                "unknown",
                Optional.Missing<string>(),
                Optional.Missing<string>(),
                Optional.Missing<DateOnly>(),
                Optional.Missing<int>(),
                request.IsVariousArtists,
                NotOnLabel: false,
                Optional.Missing<string>(),
                [],
                [.. request.ArtistCredits?.Select(ToImportArtistCredit) ?? []],
                [],
                [],
                [],
                [],
                CreateCatalogTracks: true,
                []));
            ReleaseImportDraftTrack[] rows = [.. (request.Tracks ?? []).Select(track => ToMatchRow(draft, track))];
            Track[] catalogTracks = await context.Tracks.AsNoTracking()
                .Where(track => track.CollectionId == collectionId)
                .ToArrayAsync(cancellationToken);
            TrackMatchLookup matches = await TrackMatchLookup.LoadAsync(
                context,
                collectionId,
                [draft],
                rows,
                catalogTracks,
                await ImportMainArtistLookup.LoadAsync(context, collectionId, cancellationToken),
                cancellationToken);
            return Results.Ok(rows.Select(matches.ForTrack).ToArray());
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(exception.Code, exception.Message);
        }
    }

    private static bool HasMissingEntry<T>(IReadOnlyList<T>? entries)
        where T : class
    {
        return entries?.Any(entry => entry is null) == true;
    }

    private static ReleaseImportDraftTrack ToMatchRow(ReleaseImportDraft draft, TrackMatchesTrackRequest request)
    {
        var row = ReleaseImportDraftTrack.CreateWithoutFile(
            draft.CollectionId, draft.Id, ReleaseImportDraftTrackId.New());
        row.UpdateEditableFields(new DraftTrackEditableFields(
            null,
            null,
            null,
            request.Title,
            request.DurationSeconds is { } seconds ? TimeSpan.FromSeconds(seconds) : null,
            null,
            [],
            [.. request.ArtistCredits?.Select(ToImportArtistCredit) ?? []],
            request.InheritReleaseArtistCredits,
            [],
            ReleaseImportTrackMode.Create,
            null,
            IsSkipped: false,
            []));
        return row;
    }
}
