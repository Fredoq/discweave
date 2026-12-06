// Every test class owns its API host and SQLite database, so test classes run in parallel.
// Tests that change process-wide state, such as environment variables, opt out through a
// collection with DisableParallelization = true (see HealthEndpointTests).
[assembly: CollectionBehavior(CollectionBehavior.CollectionPerClass, DisableTestParallelization = false)]
[assembly: TestCollectionOrderer("DiscWeave.Api.Tests.LargestClassesFirstOrderer", "DiscWeave.Api.Tests")]
