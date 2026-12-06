using DiscWeave.Api.Features.Imports;
using DiscWeave.Domain.Imports;
using DiscWeave.Domain.SharedKernel.Ids;

namespace DiscWeave.Api.Tests;

public sealed class ReleaseImportDraftTrackOrderTests
{
    [Fact(DisplayName = "Draft tracks are ordered by disc, side and position whatever order they load in")]
    public void Draft_tracks_are_ordered_by_disc_side_and_position()
    {
        var collectionId = CollectionId.New();
        var draftId = ReleaseImportDraftId.New();
        ReleaseImportDraftTrack[] loaded =
        [
            Track(collectionId, draftId, "2", "B", 1, "Disc two"),
            Track(collectionId, draftId, "1", "A", 2, "Second"),
            Track(collectionId, draftId, "10", "A", 1, "Disc ten"),
            Track(collectionId, draftId, "1", "A", 1, "First"),
        ];

        ReleaseImportDraftTrack[] ordered = ReleaseImportResponseMapper.OrderDraftTracks(loaded);

        string[] expected = ["First", "Second", "Disc two", "Disc ten"];
        Assert.Equal(expected, ordered.Select(track => track.Title));
    }

    [Fact(DisplayName = "Draft tracks with the same disc, side and position keep one order")]
    public void Tied_draft_tracks_keep_one_order()
    {
        var collectionId = CollectionId.New();
        var draftId = ReleaseImportDraftId.New();
        ReleaseImportDraftTrack first = Track(collectionId, draftId, "1", "A", 1, "First");
        ReleaseImportDraftTrack second = Track(collectionId, draftId, "1", "A", 1, "Second");

        ReleaseImportDraftTrack[] forward = ReleaseImportResponseMapper.OrderDraftTracks([first, second]);
        ReleaseImportDraftTrack[] reversed = ReleaseImportResponseMapper.OrderDraftTracks([second, first]);

        Assert.Equal(forward.Select(track => track.Id), reversed.Select(track => track.Id));
    }

    private static ReleaseImportDraftTrack Track(
        CollectionId collectionId,
        ReleaseImportDraftId draftId,
        string disc,
        string side,
        int position,
        string title)
    {
        return ReleaseImportDraftTrack.CreateExternalMetadata(
            collectionId,
            draftId,
            ReleaseImportDraftTrackId.New(),
            new DraftTrackEditableFields(
                position,
                disc,
                side,
                title,
                null,
                null,
                [],
                [],
                false,
                [],
                ReleaseImportTrackMode.Create,
                null,
                false,
                []));
    }
}
