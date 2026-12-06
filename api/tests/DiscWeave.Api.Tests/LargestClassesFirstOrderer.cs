using System.Reflection;
using Xunit.Abstractions;

namespace DiscWeave.Api.Tests;

/// <summary>
/// Starts the test classes with the most tests first. Test classes run in parallel, so a large class
/// that happens to start last would otherwise run alone at the end of the run.
/// </summary>
public sealed class LargestClassesFirstOrderer : ITestCollectionOrderer
{
    private const string ImplicitCollectionPrefix = "Test collection for ";

    public IEnumerable<ITestCollection> OrderTestCollections(IEnumerable<ITestCollection> testCollections)
    {
        ArgumentNullException.ThrowIfNull(testCollections);

        return testCollections
            .OrderByDescending(TestMethodCount)
            .ThenBy(collection => collection.DisplayName, StringComparer.Ordinal);
    }

    private static int TestMethodCount(ITestCollection collection)
    {
        if (!collection.DisplayName.StartsWith(ImplicitCollectionPrefix, StringComparison.Ordinal))
        {
            return 0;
        }

        string className = collection.DisplayName[ImplicitCollectionPrefix.Length..];
        Type? testClass = typeof(LargestClassesFirstOrderer).Assembly.GetType(className);

        return testClass is null
            ? 0
            : testClass
                .GetMethods(BindingFlags.Instance | BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic)
                .Count(method => method.GetCustomAttributes<FactAttribute>(inherit: true).Any());
    }
}
