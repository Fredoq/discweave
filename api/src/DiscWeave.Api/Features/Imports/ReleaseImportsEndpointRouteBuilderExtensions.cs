using DiscWeave.Api.Auth;
using DiscWeave.Api.Features.TrackRelations;
using DiscWeave.Api.Http;
using DiscWeave.Application.Security;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore.Storage;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportsEndpointRouteBuilderExtensions
{
    private const string ReleaseImportDraftNotFoundCode = "release_import_draft.not_found";
    private const string ReleaseImportDraftNotFoundMessage = "Release import draft was not found";

    public static IEndpointRouteBuilder MapReleaseImportsEndpoints(this IEndpointRouteBuilder endpoints)
    {
        RouteGroupBuilder group = endpoints.MapGroup("/api/imports")
            .WithTags("Imports")
            .RequireAuthorization(DiscWeaveAuthorizationPolicies.CollectionMember);

        _ = group.MapGet("", ListImportsAsync).WithName("ListReleaseImports");
        _ = group.MapGet("/track-candidates", SearchTrackCandidatesAsync).WithName("SearchImportTrackCandidates");
        _ = group.MapPost("/track-matches", FindTrackMatchesAsync).WithName("FindImportTrackMatches");
        _ = group.MapGet("/{sessionId:guid}", GetImportAsync).WithName("GetReleaseImport");
        _ = group.MapGet("/desktop-downloads/macos", DownloadMacOsDesktopAsync).WithName("DownloadMacOsDesktop");
        _ = group.MapPost("/desktop-folder-scans", AcceptDesktopFolderScanAsync)
            .WithMetadata(new RequestSizeLimitAttribute(128 * 1024 * 1024))
            .WithName("AcceptDesktopFolderScan");
        _ = group.MapPost("/{sessionId:guid}/desktop-folder-scans", AppendDesktopFolderScanAsync)
            .WithMetadata(new RequestSizeLimitAttribute(128 * 1024 * 1024))
            .WithName("AppendDesktopFolderScan");
        _ = group.MapGet("/{sessionId:guid}/folder-baseline", GetFolderBaselineAsync).WithName("GetReleaseImportFolderBaseline");
        _ = group.MapPost("/recommended-release-drafts", CreateRecommendedReleaseDraftAsync).WithName("CreateRecommendedReleaseDraft");
        _ = group.MapPost("/external-release-drafts", CreateExternalReleaseDraftAsync).WithName("CreateExternalReleaseDraft");
        _ = group.MapPut("/{sessionId:guid}/drafts/{draftId:guid}/external-provenance/releases/{releaseId:guid}", SelectExternalReleaseProvenanceAsync)
            .WithName("SelectExternalReleaseProvenanceRelease");
        _ = group.MapPut("/{sessionId:guid}/drafts/{draftId:guid}/external-provenance/tracks/{trackId:guid}", SelectExternalTrackProvenanceAsync)
            .WithName("SelectExternalProvenanceTrack");
        _ = group.MapPost("/{sessionId:guid}/drafts/{draftId:guid}/external-binding/rebind/musicbrainz", RebindExternalMusicBrainzAsync)
            .WithName("RebindExternalMusicBrainzBinding");
        _ = group.MapPost("/{sessionId:guid}/drafts/{draftId:guid}/external-binding/rebind/discogs", RebindExternalDiscogsAsync)
            .WithName("RebindExternalDiscogsBinding");
        _ = group.MapPost("/{sessionId:guid}/drafts/{draftId:guid}/external-binding/attach-discogs-release", AttachExternalDiscogsReleaseAsync)
            .WithName("AttachExternalDiscogsRelease");
        _ = group.MapPut("/{sessionId:guid}/drafts/{draftId:guid}", UpdateDraftAsync).WithName("UpdateReleaseImportDraft");
        _ = group.MapPost("/{sessionId:guid}/archive", ArchiveImportAsync).WithName("ArchiveReleaseImport");
        _ = group.MapGet("/{sessionId:guid}/drafts/{draftId:guid}/cover-artwork", GetCoverArtworkAsync).WithName("GetImportCoverArtwork");
        _ = group.MapGet("/{sessionId:guid}/drafts/{draftId:guid}/cover-artwork/image", GetSelectedCoverArtworkAsync).WithName("GetSelectedImportCoverArtwork");
        _ = group.MapGet("/{sessionId:guid}/drafts/{draftId:guid}/cover-artwork/candidates/{candidateId:guid}", GetCandidateCoverArtworkAsync).WithName("GetImportCoverCandidate");
        _ = group.MapPut("/{sessionId:guid}/drafts/{draftId:guid}/cover-artwork", SelectCoverArtworkAsync).WithName("SelectImportCoverArtwork");
        _ = group.MapPost("/{sessionId:guid}/drafts/{draftId:guid}/cover-artwork", UploadCoverArtworkAsync).WithName("UploadImportCoverArtwork");
        _ = group.MapGet("/{sessionId:guid}/drafts/{draftId:guid}/cover-artwork/search", SearchExternalCoverArtworkAsync).WithName("SearchExternalImportCoverArtwork");
        _ = group.MapGet("/{sessionId:guid}/drafts/{draftId:guid}/cover-artwork/releases/{releaseId:guid}", GetExternalCoverArtworkAsync).WithName("GetExternalImportCoverArtwork");
        _ = group.MapGet("/{sessionId:guid}/drafts/{draftId:guid}/cover-artwork/releases/{releaseId:guid}/images/{imageId}", PreviewExternalCoverArtworkAsync).WithName("PreviewExternalImportCoverArtwork");
        _ = group.MapPost("/{sessionId:guid}/drafts/{draftId:guid}/cover-artwork/external-selection", SelectExternalCoverArtworkAsync).WithName("SelectExternalImportCoverArtwork");
        _ = group.MapDelete("/{sessionId:guid}", DeleteImportAsync).WithName("DeleteReleaseImport");
        _ = group.MapPost("/{sessionId:guid}/drafts/{draftId:guid}/confirmation-preflight", PreflightDraftConfirmationAsync)
            .WithName("PreflightReleaseImportDraftConfirmation");
        _ = group.MapPost("/{sessionId:guid}/drafts/{draftId:guid}/wanted-matches", FindWantedMatchesAsync)
            .WithName("FindReleaseImportWantedMatches");
        _ = group.MapPost("/{sessionId:guid}/loose-file-drafts", CreateLooseFileDraftAsync).WithName("CreateReleaseImportDraftFromLooseFiles");
        _ = group.MapPost("/{sessionId:guid}/loose-file-attachments", AttachLooseFilesToReleaseAsync).WithName("AttachReleaseImportLooseFilesToRelease");
        _ = group.MapPost("/{sessionId:guid}/loose-file-trash", MarkLooseFilesTrashedAsync).WithName("MarkReleaseImportLooseFilesTrashed");
        _ = group.MapPut("/{sessionId:guid}/relation-suggestions/{suggestionId:guid}", UpdateRelationSuggestionAsync).WithName("UpdateReleaseImportRelationSuggestion");
        _ = group.MapPost("/{sessionId:guid}/drafts/{draftId:guid}/confirm", ConfirmDraftAsync).WithName("ConfirmReleaseImportDraft");
        _ = group.MapPost("/{sessionId:guid}/drafts/{draftId:guid}/skip", SkipDraftAsync).WithName("SkipReleaseImportDraft");

        return endpoints;
    }

    private static async Task<IResult> GetImportAsync(Guid sessionId, DiscWeaveDbContext context, ICurrentCollection currentCollection, CancellationToken cancellationToken)
    {
        ReleaseImportSession? session = await FindSessionAsync(context, currentCollection.CollectionId, sessionId, cancellationToken);

        return session is null
            ? EndpointErrors.NotFound("release_import.not_found", "Release import session was not found")
            : Results.Ok(await ReleaseImportResponseMapper.ToDetailResponseAsync(session, context, currentCollection.CollectionId, cancellationToken));
    }

    private static async Task<IResult> AcceptDesktopFolderScanAsync(
        DesktopFolderScanRequest request,
        ImportCoverArtifactStore coverStore,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        try
        {
            ReleaseImportScanResult result = await ReleaseImportScanService.AcceptDesktopAsync(
                request,
                coverStore,
                context,
                currentCollection.CollectionId,
                cancellationToken);
            return Results.Created(
                $"/api/imports/{result.Session.Id.Value}",
                await ReleaseImportResponseMapper.ToDetailResponseAsync(result.Session, context, result.CollectionId, cancellationToken));
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(exception.Code, exception.Message);
        }
    }

    private static async Task<IResult> UpdateDraftAsync(
        Guid sessionId,
        Guid draftId,
        ReleaseImportDraftUpdateRequest request,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        CancellationToken cancellationToken)
    {
        ReleaseImportDraft? draft = await FindDraftAsync(context, currentCollection.CollectionId, sessionId, draftId, cancellationToken);
        if (draft is null)
        {
            return ReleaseImportDraftNotFound();
        }

        try
        {
            await ApplyDraftUpdateAsync(request, draft, context, cancellationToken);
            _ = await context.SaveChangesAsync(cancellationToken);
            ReleaseImportSession session = await FindSessionAsync(context, currentCollection.CollectionId, sessionId, cancellationToken)
                ?? throw new InvalidOperationException("Release import session is required");

            return Results.Ok(await ReleaseImportResponseMapper.ToDetailResponseAsync(session, context, currentCollection.CollectionId, cancellationToken));
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(exception.Code, exception.Message);
        }
    }

    private static ReleaseImportArtistCredit ToImportArtistCredit(ReleaseImportArtistCreditRequest request)
    {
        return new ReleaseImportArtistCredit(
            request.ArtistId,
            request.Name ?? string.Empty,
            request.Role ?? string.Empty,
            ToImportArtistCreditExternalSource(request.ExternalSource));
    }

    private static ReleaseImportArtistCreditExternalSource? ToImportArtistCreditExternalSource(
        ReleaseImportArtistCreditExternalSourceRequest? source)
    {
        if (source is null)
        {
            return null;
        }

        string providerName = source.ProviderName?.Trim() ?? string.Empty;
        string resourceType = source.ResourceType?.Trim() ?? string.Empty;
        string externalId = source.ExternalId?.Trim() ?? string.Empty;
        return providerName.Length == 0 || resourceType.Length == 0 || externalId.Length == 0
            ? null
            : new ReleaseImportArtistCreditExternalSource(
                providerName,
                resourceType,
                externalId,
                source.SourceUrl?.Trim() ?? string.Empty);
    }

    private static ReleaseImportLabel ToImportLabel(ReleaseImportLabelRequest request)
    {
        return new ReleaseImportLabel(request.LabelId, request.Name ?? string.Empty, request.CatalogNumber, request.HasNoCatalogNumber, request.DiscogsLabelId);
    }

    private static async Task<IResult> PreflightDraftConfirmationAsync( // NOSONAR: endpoint dependencies are explicit for collection isolation.
        Guid sessionId,
        Guid draftId,
        ReleaseImportDraftUpdateRequest request,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        TrackStackAssignmentService assignmentService,
        IExternalReleaseBindingValidator bindingValidator,
        Guid? wantedReleaseId,
        CancellationToken cancellationToken)
    {
        ReleaseImportDraft? draft = await FindDraftAsync(context, currentCollection.CollectionId, sessionId, draftId, cancellationToken);
        if (draft is null)
        {
            return ReleaseImportDraftNotFound();
        }

        try
        {
            await ApplyDraftUpdateAsync(request, draft, context, cancellationToken);
            ReleaseImportConfirmationPreflightResponse? response = await ReleaseImportConfirmationPreflightService.PreflightAsync(
                new ReleaseImportConfirmationSelection(sessionId, draftId, wantedReleaseId),
                context,
                currentCollection.CollectionId,
                assignmentService,
                bindingValidator,
                cancellationToken);
            return response is null
                ? ReleaseImportDraftNotFound()
                : Results.Ok(response);
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(exception.Code, exception.Message);
        }
    }

    private static async Task<IResult> ConfirmDraftAsync(
        Guid sessionId,
        Guid draftId,
        ReleaseImportConfirmationService confirmation,
        DiscWeaveDbContext context,
        ICurrentCollection currentCollection,
        Guid? wantedReleaseId,
        CancellationToken cancellationToken)
    {
        try
        {
            ReleaseImportSession? session = await confirmation.ConfirmAsync(
                sessionId, draftId, context, currentCollection.CollectionId, wantedReleaseId, cancellationToken);
            return session is null
                ? ReleaseImportDraftNotFound()
                : Results.Ok(await ReleaseImportResponseMapper.ToDetailResponseAsync(session, context, currentCollection.CollectionId, cancellationToken));
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(exception.Code, exception.Message);
        }
    }

    private static async Task<IResult> SkipDraftAsync(Guid sessionId, Guid draftId, DiscWeaveDbContext context, ICurrentCollection currentCollection, CancellationToken cancellationToken)
    {
        await using IAsyncDisposable mutationLock = await ReleaseImportConfirmationService.AcquireDraftMutationLockAsync(
            currentCollection.CollectionId,
            sessionId,
            draftId,
            cancellationToken);

        // A release added to the shared import at the same time must not end up in a finished import.
        await using IDbContextTransaction transaction = await context.Database.BeginTransactionAsync(cancellationToken);
        ReleaseImportDraft? draft = await FindDraftAsync(context, currentCollection.CollectionId, sessionId, draftId, cancellationToken);
        if (draft is null)
        {
            return ReleaseImportDraftNotFound();
        }

        try
        {
            draft.Skip();
            ReleaseImportSession session = await FindSessionAsync(context, currentCollection.CollectionId, sessionId, cancellationToken)
                ?? throw new InvalidOperationException("Release import session is required");
            await ReleaseImportConfirmationService.UpdateSessionStatusAsync(context, session, draft, cancellationToken);
            _ = await context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return Results.Ok(await ReleaseImportResponseMapper.ToDetailResponseAsync(session, context, currentCollection.CollectionId, cancellationToken));
        }
        catch (DomainException exception)
        {
            return EndpointErrors.BadRequest(exception.Code, exception.Message);
        }
    }

}
