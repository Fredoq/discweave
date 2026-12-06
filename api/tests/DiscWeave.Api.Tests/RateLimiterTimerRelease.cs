using System.Reflection;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.Extensions.Hosting;

namespace DiscWeave.Api.Tests;

/// <summary>
/// Disposes the rate limiters of a stopping test host.
/// </summary>
/// <remarks>
/// ASP.NET Core's rate limiting middleware creates partitioned limiters whose replenishment timers are never
/// disposed. In a long-lived production process that is harmless, but every timer keeps a stopped test host
/// (its service provider, routing tables and EF services) reachable, so a test run used to grow to several
/// gigabytes. The middleware keeps the limiters in private fields, so they are found by walking the request
/// pipeline of the in-memory test server. If a framework update changes that shape, nothing is disposed and the
/// tests behave as before, only with the old memory growth.
/// </remarks>
public sealed class RateLimiterTimerRelease(IServer server) : IHostedService
{
    private const BindingFlags InstanceFields = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
    private const int MaximumVisitedObjects = 4096;

    public Task StartAsync(CancellationToken cancellationToken)
    {
        return Task.CompletedTask;
    }

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        foreach (IAsyncDisposable limiter in FindPipelineRateLimiters(server))
        {
            await limiter.DisposeAsync();
        }
    }

    private static List<IAsyncDisposable> FindPipelineRateLimiters(object root)
    {
        var limiters = new List<IAsyncDisposable>();
        var visited = new HashSet<object>(ReferenceEqualityComparer.Instance);
        var pending = new Queue<object>();
        pending.Enqueue(root);

        while (pending.Count > 0 && visited.Count < MaximumVisitedObjects)
        {
            object current = pending.Dequeue();
            if (!visited.Add(current))
            {
                continue;
            }

            if (IsRateLimiter(current) && current is IAsyncDisposable limiter)
            {
                limiters.Add(limiter);
                continue;
            }

            if (current is Delegate callback)
            {
                EnqueueIfPipelineObject(pending, callback.Target);
                continue;
            }

            if (current is object?[] items)
            {
                foreach (object? item in items)
                {
                    EnqueueIfPipelineObject(pending, item);
                }

                continue;
            }

            for (Type? type = current.GetType(); type is not null && type != typeof(object); type = type.BaseType)
            {
                foreach (FieldInfo field in type.GetFields(InstanceFields))
                {
                    if (!field.FieldType.IsValueType)
                    {
                        EnqueueIfPipelineObject(pending, field.GetValue(current));
                    }
                }
            }
        }

        return limiters;
    }

    private static bool IsRateLimiter(object value)
    {
        // Covers both RateLimiter and PartitionedRateLimiter<TResource>, which do not share a base type.
        return value.GetType().Namespace == typeof(RateLimiter).Namespace && value is IAsyncDisposable;
    }

    private static void EnqueueIfPipelineObject(Queue<object> pending, object? value)
    {
        if (value is null)
        {
            return;
        }

        if (IsRateLimiter(value) || value is Delegate or object?[])
        {
            pending.Enqueue(value);
            return;
        }

        string? typeNamespace = value.GetType().Namespace;
        if (value.GetType().FullName == "System.Runtime.CompilerServices.Closure")
        {
            pending.Enqueue(value);
            return;
        }

        if (typeNamespace is not null &&
            (typeNamespace.StartsWith("Microsoft.AspNetCore", StringComparison.Ordinal) ||
             typeNamespace.StartsWith("DiscWeave", StringComparison.Ordinal)))
        {
            pending.Enqueue(value);
        }
    }
}
