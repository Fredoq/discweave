using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Errors;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportsEndpointRouteBuilderExtensions
{
    private static async Task UpdateTracksAsync( // NOSONAR: this endpoint applies ordered updates with explicit validation.
        ReleaseImportDraftUpdateRequest request,
        ReleaseImportDraft draft,
        DiscWeaveDbContext context,
        CancellationToken cancellationToken)
    {
        if (request.Tracks is null)
        {
            return;
        }

        ReleaseImportDraftTrack[] tracks = await context.ReleaseImportDraftTracks
            .Where(track => track.CollectionId == draft.CollectionId && track.DraftId == draft.Id)
            .ToArrayAsync(cancellationToken);
        Dictionary<Guid, ReleaseImportDraftTrack> tracksById = tracks.ToDictionary(track => track.Id.Value);
        await SyncRowsWithoutFileAsync(request.Tracks, draft, tracksById, context, cancellationToken);
        TrackId[] requestedSelectedTrackIds =
        [
            .. request.Tracks
                .Select(track => track.SelectedTrackId)
                .Where(id => id.HasValue)
                .Select(id => new TrackId(id!.Value)) // NOSONAR: HasValue was checked immediately before projection.
                .Distinct()
        ];
        HashSet<TrackId> existingSelectedTrackIds = requestedSelectedTrackIds.Length == 0
            ? []
            :
            [
                .. await context.Tracks
                    .Where(candidate =>
                        candidate.CollectionId == draft.CollectionId &&
                        requestedSelectedTrackIds.Contains(candidate.Id))
                    .Select(candidate => candidate.Id)
                    .ToArrayAsync(cancellationToken)
            ];

        foreach (ReleaseImportDraftTrackUpdateRequest trackRequest in request.Tracks)
        {
            if (!tracksById.TryGetValue(trackRequest.Id, out ReleaseImportDraftTrack? track))
            {
                throw new DomainException("release_import.track_not_found", "Release import draft track was not found");
            }

            TrackId? selectedTrackId = trackRequest.SelectedTrackId is null
                ? null
                : new TrackId(trackRequest.SelectedTrackId.Value);
            ReleaseImportTrackMode trackMode = ParseTrackMode(
                trackRequest.TrackMode,
                selectedTrackId,
                draft.CreateCatalogTracks);
            if (selectedTrackId is { } trackId && !existingSelectedTrackIds.Contains(trackId))
            {
                throw new DomainException(
                    "release_import.selected_track_not_found",
                    "Selected import track was not found");
            }

            bool hasExplicitVersionYear = track.SourceKind == ReleaseImportSourceKind.LocalFiles &&
                (trackRequest.HasExplicitVersionYear ||
                    (trackRequest.VersionYear is not null && trackRequest.VersionYear != draft.Year));
            int? versionYear = hasExplicitVersionYear
                ? trackRequest.VersionYear
                : trackRequest.VersionYear ?? draft.Year;

            var fields = new DraftTrackEditableFields(
                trackRequest.Position,
                trackRequest.Disc,
                trackRequest.Side,
                trackRequest.Title,
                trackRequest.DurationSeconds is null ? null : TimeSpan.FromSeconds(trackRequest.DurationSeconds.Value),
                versionYear,
                trackRequest.ArtistNames ?? [],
                [.. trackRequest.ArtistCredits?.Select(ToImportArtistCredit) ?? []],
                trackRequest.InheritReleaseArtistCredits ?? ShouldDefaultTrackInheritance(trackRequest),
                trackRequest.SelectedArtistIds ?? [],
                trackMode,
                selectedTrackId,
                trackRequest.IsSkipped,
                track.Issues,
                trackRequest.IsOriginal,
                hasExplicitVersionYear,
                trackRequest.HasNoTitle,
                trackRequest.TitleBeforeLink,
                trackRequest.HadNoTitleBeforeLink);
            if (track.SourceKind == ReleaseImportSourceKind.ExternalMetadata)
            {
                draft.ApplyExternalTrackReviewEdit(track, fields);
            }
            else
            {
                if (trackRequest.ExternalSources is not null)
                {
                    track.UnionAuthoritativeExternalSources(
                        ReleaseImportProviderReferenceMapper.ToDomain(trackRequest.ExternalSources));
                }

                track.UpdateEditableFields(fields);
            }
        }
    }

    /// <summary>
    /// The collector adds and removes rows without a file, so the request lists all of them.
    /// Rows with a file always stay, because they come from the scan.
    /// </summary>
    private static async Task SyncRowsWithoutFileAsync(
        IReadOnlyList<ReleaseImportDraftTrackUpdateRequest> requests,
        ReleaseImportDraft draft,
        Dictionary<Guid, ReleaseImportDraftTrack> tracksById,
        DiscWeaveDbContext context,
        CancellationToken cancellationToken)
    {
        if (draft.SourceKind != ReleaseImportSourceKind.LocalFiles)
        {
            return;
        }

        HashSet<Guid> requestedIds = [.. requests.Select(track => track.Id)];
        foreach (ReleaseImportDraftTrack removed in tracksById.Values
            .Where(track => track.IsWithoutFile && !requestedIds.Contains(track.Id.Value))
            .ToArray())
        {
            _ = tracksById.Remove(removed.Id.Value);
            _ = context.ReleaseImportDraftTracks.Remove(removed);
        }

        ReleaseImportDraftTrackId[] addedIds =
        [
            .. requests
                .Where(track => track.IsWithoutFile && track.Id != Guid.Empty && !tracksById.ContainsKey(track.Id))
                .Select(track => new ReleaseImportDraftTrackId(track.Id))
                .Distinct()
        ];
        if (addedIds.Length == 0 ||
            await context.ReleaseImportDraftTracks.AnyAsync(track => addedIds.Contains(track.Id), cancellationToken))
        {
            return;
        }

        foreach (ReleaseImportDraftTrackId id in addedIds)
        {
            var added = ReleaseImportDraftTrack.CreateWithoutFile(draft.CollectionId, draft.Id, id);
            _ = context.ReleaseImportDraftTracks.Add(added);
            tracksById.Add(id.Value, added);
        }
    }
}
