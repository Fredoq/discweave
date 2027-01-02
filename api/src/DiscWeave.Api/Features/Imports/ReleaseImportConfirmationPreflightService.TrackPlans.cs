using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.Collection;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Optional;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Features.Imports;

public static partial class ReleaseImportConfirmationPreflightService
{
    private static async Task<TrackPlanBuildResult> BuildTrackPlansAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        PreflightTarget target,
        IReadOnlyList<ReleaseImportDraftTrack> skippedTracks,
        IReadOnlyList<ReleaseImportDraftTrack> includedTracks,
        CancellationToken cancellationToken)
    {
        List<ReleaseImportConfirmationTrackPlanResponse> trackPlans = [];
        var counters = new TrackPlanCounters();

        foreach (ReleaseImportDraftTrack skippedTrack in skippedTracks)
        {
            trackPlans.Add(SkippedTrackPlan(skippedTrack));
        }

        foreach (ReleaseImportDraftTrack includedTrack in includedTracks)
        {
            IncludedTrackPlan includedPlan = await IncludedTrackPlanAsync(context, collectionId, target, includedTrack, cancellationToken);
            counters.CountPlan(includedPlan.LocalFileAction, includedPlan.DigitalTrackFileLinkAction);
            trackPlans.Add(includedPlan.Plan);
        }

        IReadOnlyList<ReleaseTrack> otherRows = await OtherRowsWithoutFileAsync(
            context, collectionId, target, includedTracks, cancellationToken);
        foreach (ReleaseTrack _ in otherRows.Where(row => target.LinkedFiles?.Find(row.TrackId) is not null))
        {
            counters.CountPlan(ActionSkip, ActionCreate);
        }

        return new TrackPlanBuildResult(trackPlans, counters);
    }

    /// <summary>Rows of an existing release that this import does not touch and that have no file yet.</summary>
    private static async Task<IReadOnlyList<ReleaseTrack>> OtherRowsWithoutFileAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        PreflightTarget target,
        IReadOnlyList<ReleaseImportDraftTrack> includedTracks,
        CancellationToken cancellationToken)
    {
        if (target.WantedRelease is not { } wantedRelease)
        {
            return [];
        }

        ReleaseTrackId[] linkedRowIds = target.DigitalOwnedItem is { } digitalOwnedItem
            ? await context.DigitalTrackFileLinks.AsNoTracking()
                .Where(link => link.CollectionId == collectionId && link.DigitalOwnedItemId == digitalOwnedItem.Id)
                .Select(link => link.ReleaseTrackId)
                .ToArrayAsync(cancellationToken)
            : [];
        HashSet<ReleaseTrackId> coveredRowIds =
        [
            .. linkedRowIds,
            .. includedTracks
                .Select(track => wantedRelease.RowsByDraftTrackId.GetValueOrDefault(track.Id)?.Id)
                .OfType<ReleaseTrackId>()
        ];
        return [.. wantedRelease.Release.Tracklist.Where(row => !coveredRowIds.Contains(row.Id))];
    }

    private static ReleaseImportConfirmationTrackPlanResponse SkippedTrackPlan(ReleaseImportDraftTrack skippedTrack)
    {
        return new ReleaseImportConfirmationTrackPlanResponse(
            skippedTrack.Id.Value,
            skippedTrack.Title,
            skippedTrack.Position,
            IsSkipped: true,
            skippedTrack.SelectedTrackId?.Value,
            ActionSkip,
            ActionSkip,
            ActionSkip);
    }

    private static async Task<IncludedTrackPlan> IncludedTrackPlanAsync(
        DiscWeaveDbContext context,
        CollectionId collectionId,
        PreflightTarget target,
        ReleaseImportDraftTrack includedTrack,
        CancellationToken cancellationToken)
    {
        string trackAction = includedTrack.TrackMode switch
        {
            _ when target.WantedRelease?.KeptRow(includedTrack) is not null => ActionReuse,
            ReleaseImportTrackMode.Create => ActionCreate,
            ReleaseImportTrackMode.Link => ActionReuse,
            ReleaseImportTrackMode.ReleaseOnly => ActionReleaseOnly,
            _ => throw new InvalidOperationException("Release import track mode is not supported")
        };

        if (includedTrack.LocalFile is not PresentOptionalValue<ReleaseImportLocalFileDescriptor> { Value: { } localFileDescriptor })
        {
            TrackId? catalogTrackId = includedTrack.SelectedTrackId ?? target.WantedRelease?.KeptRow(includedTrack)?.TrackId;
            string linkedFileAction = target.LinkedFiles?.Find(catalogTrackId) is null
                ? ActionSkip
                : await FileLinkActionAsync(target, null, includedTrack, context, collectionId, cancellationToken);
            if (linkedFileAction == ActionRelink)
            {
                // A row that already has a file keeps it.
                linkedFileAction = ActionUnchanged;
            }

            return new IncludedTrackPlan(
                new ReleaseImportConfirmationTrackPlanResponse(
                    includedTrack.Id.Value,
                    includedTrack.Title,
                    includedTrack.Position,
                    IsSkipped: false,
                    includedTrack.SelectedTrackId?.Value,
                    trackAction,
                    ActionSkip,
                    linkedFileAction),
                ActionSkip,
                linkedFileAction);
        }

        LocalAudioFile? localFile = await FindLocalAudioFileAsync(context, collectionId, localFileDescriptor, cancellationToken);
        string localFileAction = localFile is null ? ActionCreate : ActionUpdate;
        string fileLinkAction = await FileLinkActionAsync(
            target,
            localFile,
            includedTrack,
            context,
            collectionId,
            cancellationToken);

        return new IncludedTrackPlan(
            new ReleaseImportConfirmationTrackPlanResponse(
                includedTrack.Id.Value,
                includedTrack.Title,
                includedTrack.Position,
                IsSkipped: false,
                includedTrack.SelectedTrackId?.Value,
                trackAction,
                localFileAction,
                fileLinkAction),
            localFileAction,
            fileLinkAction);
    }

    private sealed record TrackPlanBuildResult(
        IReadOnlyList<ReleaseImportConfirmationTrackPlanResponse> Plans,
        TrackPlanCounters Counters);

    private sealed record IncludedTrackPlan(
        ReleaseImportConfirmationTrackPlanResponse Plan,
        string LocalFileAction,
        string DigitalTrackFileLinkAction);

    private sealed class TrackPlanCounters
    {
        public int NewLocalAudioFiles { get; private set; }

        public int UpdatedLocalAudioFiles { get; private set; }

        public int NewDigitalTrackFileLinks { get; private set; }

        public int RelinkedDigitalTrackFileLinks { get; private set; }

        public int UnchangedDigitalTrackFileLinks { get; private set; }

        public void CountPlan(string localFileAction, string fileLinkAction)
        {
            if (localFileAction == ActionCreate)
            {
                NewLocalAudioFiles++;
            }
            else if (localFileAction == ActionUpdate)
            {
                UpdatedLocalAudioFiles++;
            }

            if (fileLinkAction == ActionCreate)
            {
                NewDigitalTrackFileLinks++;
            }
            else if (fileLinkAction == ActionRelink)
            {
                RelinkedDigitalTrackFileLinks++;
            }
            else if (fileLinkAction == ActionUnchanged)
            {
                UnchangedDigitalTrackFileLinks++;
            }
        }
    }
}
