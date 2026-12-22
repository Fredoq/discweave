using DiscWeave.Domain.Catalog;
using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Infrastructure.Persistence;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace DiscWeave.Infrastructure.Tests;

public sealed class UntitledTrackBaselineUpgradeTests(SqliteFixture sqlite) : IClassFixture<SqliteFixture>
{
    private static readonly string[] Titles =
    [
        "Untitled", " untitled ", "[untitled]", "[Untitled] (Dub)", "Untitled (Siriusmo Remix)", "Untitled (Edit) [Live]",
        "Untitled(Edit)(Live)", "Untitled (Remix (Part 2))", "Untitled 1", "Untitled Love", "Untitled (Part 1) Extended",
        "Untitled (Part 1) And (Part 2)", "My Untitled", "Blue Monday"
    ];

    [Fact(DisplayName = "The one-time upgrade script marks untitled tracks by the same rule as the application")]
    public async Task The_one_time_upgrade_script_marks_untitled_tracks_by_the_same_rule_as_the_application()
    {
        string connectionString = await sqlite.CreateDatabaseAsync();
        var collectionId = CollectionId.New();
        await using (DiscWeaveDbContext legacy = new(CreateOptions(connectionString)))
        {
            _ = await legacy.Database.EnsureCreatedAsync();
            await TestCollectionFactory.AddCollectionAsync(legacy, collectionId);
            Track[] tracks = [.. Titles.Select(title => Track.Create(collectionId, TrackId.New(), title))];
            legacy.Tracks.AddRange(tracks);
            var release = Release.Create(collectionId, ReleaseId.New(), "Old Release");
            release.ReplaceTracklist(
            [
                ReleaseTrack.CreateReleaseOnly(ReleaseTrackId.New(), TrackPosition.FromNumber(1), "Untitled (Intro)", TrackDetails.Empty),
                ReleaseTrack.CreateReleaseOnly(ReleaseTrackId.New(), TrackPosition.FromNumber(2), "Untitled 2", TrackDetails.Empty)
            ]);
            _ = legacy.Releases.Add(release);
            _ = await legacy.SaveChangesAsync();
            _ = await legacy.Database.ExecuteSqlRawAsync("ALTER TABLE tracks DROP COLUMN has_no_title");
            _ = await legacy.Database.ExecuteSqlRawAsync("ALTER TABLE release_tracks DROP COLUMN has_no_title");
            _ = await legacy.Database.ExecuteSqlRawAsync("ALTER TABLE release_import_draft_tracks DROP COLUMN has_no_title");
        }

        SqliteConnection.ClearAllPools();
        await using DiscWeaveDbContext context = new(CreateOptions(connectionString));
        string script = await File.ReadAllTextAsync(FindUpgradeScript());
        _ = await context.Database.ExecuteSqlRawAsync(script);
        SqliteException secondRun = await Assert.ThrowsAsync<SqliteException>(() => context.Database.ExecuteSqlRawAsync(script));
        _ = await context.Database.ExecuteSqlRawAsync("ROLLBACK");

        Track[] upgraded = await context.Tracks.AsNoTracking().ToArrayAsync();
        Assert.Equal(Titles.Length, upgraded.Length);
        Assert.All(upgraded, track => Assert.Equal((track.Title, UntitledTrackTitle.IsPlaceholder(track.Title)), (track.Title, track.HasNoTitle)));
        Release upgradedRelease = await context.Releases.AsNoTracking().SingleAsync();
        Assert.Equal([true, false], upgradedRelease.Tracklist.OrderBy(row => row.Position.Number).Select(row => row.HasNoTitle));
        Assert.Contains("duplicate column", secondRun.Message, StringComparison.Ordinal);
    }

    private static string FindUpgradeScript()
    {
        DirectoryInfo? directory = new(AppContext.BaseDirectory);
        while (directory is not null)
        {
            string candidate = Path.Combine(directory.FullName, "docs", "backup", "upgrade-untitled-tracks.sql");
            if (File.Exists(candidate))
            {
                return candidate;
            }

            directory = directory.Parent;
        }

        throw new FileNotFoundException("The one-time untitled track upgrade script was not found");
    }

    private static DbContextOptions<DiscWeaveDbContext> CreateOptions(string connectionString)
    {
        return new DbContextOptionsBuilder<DiscWeaveDbContext>().UseSqlite(connectionString).Options;
    }
}
