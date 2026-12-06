using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace DiscWeave.Api.Tests;

internal sealed partial class ApiTestHost
{
    // Information-level request and SQL logs add console work to every request without being asserted
    // anywhere. Warnings and errors still reach the test output.
    private static readonly Dictionary<string, string?> TestLoggingSettings = new(StringComparer.Ordinal)
    {
        ["Logging:LogLevel:Default"] = "Warning",
    };

    // The EventSource logger subscribes every host's logger options to the process-wide LoggingEventSource
    // and that subscription outlives the host, so each disposed test host (service provider, routing, EF
    // services) stayed in memory until the test run ended. Tests never read EventSource logs.
    private static void RemoveEventSourceLogging(IServiceCollection services)
    {
        for (int index = services.Count - 1; index >= 0; index--)
        {
            if (IsEventSourceLogging(services[index]))
            {
                services.RemoveAt(index);
            }
        }
    }

    private static bool IsEventSourceLogging(ServiceDescriptor descriptor)
    {
        if (descriptor.IsKeyedService)
        {
            return false;
        }

        Type? implementation = descriptor.ImplementationType ??
            descriptor.ImplementationInstance?.GetType() ??
            descriptor.ImplementationFactory?.Method.ReturnType;
        Type? factoryOwner = descriptor.ImplementationFactory?.Method.DeclaringType;

        return implementation?.Namespace == "Microsoft.Extensions.Logging.EventSource" ||
            implementation?.Name.StartsWith("EventLogFiltersConfigureOptions", StringComparison.Ordinal) == true ||
            (descriptor.ServiceType == typeof(ILoggerProvider) &&
                factoryOwner?.FullName?.StartsWith("Microsoft.Extensions.Logging.EventSourceLoggerFactoryExtensions", StringComparison.Ordinal) == true);
    }

    private sealed class ConfiguredApiFactory(
        string connectionString,
        IReadOnlyDictionary<string, string?> settings,
        string environmentName,
        Action<IServiceCollection>? configureServices)
        : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            _ = builder.UseSetting("ConnectionStrings:DiscWeave", connectionString);
            _ = builder.UseSetting("DiscWeave:StorageProvider", "Sqlite");
            _ = builder.UseEnvironment(environmentName);
            _ = builder.ConfigureAppConfiguration((context, configuration) =>
            {
                _ = context;
                _ = configuration.AddInMemoryCollection(TestLoggingSettings);
                if (settings.Count > 0)
                {
                    _ = configuration.AddInMemoryCollection(settings);
                }
            });
            _ = builder.ConfigureServices(services =>
            {
                RemoveEventSourceLogging(services);
                _ = services.AddHostedService<RateLimiterTimerRelease>();
                configureServices?.Invoke(services);
            });
        }
    }
}
