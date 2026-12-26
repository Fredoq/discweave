using System.Net;
using System.Net.Http.Json;
using DiscWeave.Api.Features.Tracks;
using DiscWeave.Domain.Ratings;
using DiscWeave.Domain.SharedKernel.Ids;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Api.Tests;

public sealed partial class TrackMergeEndpointTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Differing_ratings_offer_a_choice_and_the_merge_keeps_the_chosen_value(bool chooseDuplicate)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Seed seed = await SeedAsync(host);
        await RateDuplicateAsync(host, seed, 5, isStandout: true);

        TrackMergePreviewResponse preview = await PreviewAsync(client, seed);

        Assert.True(preview.CanMerge);
        Assert.Empty(preview.Conflicts);
        TrackMergeRatingChoiceResponse choice = Assert.Single(preview.RatingChoices);
        Assert.Equal("Merge Test", choice.CriterionName);
        Assert.Collection(choice.Options,
            option => AssertOption(option, 4, false, seed.Keeper),
            option => AssertOption(option, 5, true, seed.Duplicate));

        TrackId chosen = chooseDuplicate ? seed.Duplicate : seed.Keeper;
        using HttpResponseMessage response = await ConfirmRatingsAsync(client, seed, preview.PreviewToken,
            [new TrackMergeRatingSelection(choice.CriterionId, chosen.Value)]);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        RatingValue rating = await host.WithTrackMergeContextAsync(context => context.RatingValues.SingleAsync());
        Assert.Equal(seed.Rating, rating.Id);
        Assert.Equal(seed.Keeper, Assert.IsType<TrackRatingTarget>(rating.Target).TrackId);
        Assert.Equal(chooseDuplicate ? 5 : 4, rating.Rating.Value);
        Assert.Equal(chooseDuplicate, rating.IsStandout);
    }

    [Fact]
    public async Task A_standout_mark_alone_is_offered_as_a_rating_choice()
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Seed seed = await SeedAsync(host);
        await RateDuplicateAsync(host, seed, 5, isStandout: true);
        _ = await host.WithTrackMergeContextAsync(async context =>
        {
            RatingValue value = await context.RatingValues.SingleAsync(value => value.Id == seed.Rating);
            value.UpdateRating(Rating.FromValue(5));
            return await context.SaveChangesAsync();
        });

        TrackMergePreviewResponse preview = await PreviewAsync(client, seed);

        Assert.Equal([false, true], Assert.Single(preview.RatingChoices).Options.Select(option => option.IsStandout));
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("null")]
    [InlineData("other-track")]
    [InlineData("other-criterion")]
    [InlineData("repeated")]
    public async Task A_merge_without_a_valid_choice_for_each_differing_rating_changes_nothing(string problem)
    {
        await using ApiTestHost host = await ApiTestHost.CreateAsync(sqlite);
        HttpClient client = await host.CreateAuthenticatedClientAsync();
        Seed seed = await SeedAsync(host);
        await RateDuplicateAsync(host, seed, 1);
        TrackMergePreviewResponse preview = await PreviewAsync(client, seed);
        Guid criterion = Assert.Single(preview.RatingChoices).CriterionId;
        TrackMergeRatingSelection valid = new(criterion, seed.Keeper.Value);
        TrackMergeRatingSelection[]? selections = problem switch
        {
            "missing" => [],
            "null" => null,
            "other-track" => [valid with { TrackId = seed.Other.Value }],
            "other-criterion" => [valid with { CriterionId = Guid.NewGuid() }],
            _ => [valid, valid]
        };

        using HttpResponseMessage response = await ConfirmRatingsAsync(client, seed, preview.PreviewToken, selections!);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("track_merge.rating_choice_required", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        await AssertUnchangedAsync(host, seed);
    }

    private static void AssertOption(TrackMergeRatingOptionResponse option, int value, bool isStandout, TrackId track)
    {
        Assert.Equal(value, option.Value);
        Assert.Equal(isStandout, option.IsStandout);
        Assert.Equal([track.Value], option.TrackIds);
    }

    private static async Task RateDuplicateAsync(ApiTestHost host, Seed seed, int rating, bool isStandout = false)
    {
        _ = await host.WithTrackMergeContextAsync(async context =>
        {
            RatingValue value = await context.RatingValues.SingleAsync(value => EF.Property<TrackId?>(value, "_targetTrackId") == seed.Duplicate);
            value.UpdateRating(Rating.FromValue(rating), isStandout);
            return await context.SaveChangesAsync();
        });
    }

    private static Task<HttpResponseMessage> ConfirmRatingsAsync(
        HttpClient client, Seed seed, string token, IReadOnlyList<TrackMergeRatingSelection> selections)
    {
        return client.PostAsJsonAsync("/api/tracks/merge", new TrackMergeRequest
        {
            KeeperTrackId = seed.Keeper.Value,
            DuplicateTrackIds = [seed.Duplicate.Value],
            PreviewToken = token,
            Confirmed = true,
            RatingSelections = selections
        });
    }
}
