using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace DiscWeave.Api.Tests;

[Collection("Environment variable tests")]
public sealed class LoggingConfigurationTests(WebApplicationFactory<Program> factory)
    : IClassFixture<WebApplicationFactory<Program>>
{
    [Theory(DisplayName = "Default configuration logs database commands only from warning level")]
    [InlineData("Development")]
    [InlineData("Production")]
    public void Default_configuration_logs_database_commands_only_from_warning_level(string environmentName)
    {
        string databasePath = Path.Combine(Path.GetTempPath(), $"discweave-logging-{Guid.CreateVersion7():N}.sqlite");

        try
        {
            using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder =>
            {
                _ = builder.UseSetting("environment", environmentName);
                _ = builder.UseSetting("ConnectionStrings:DiscWeave", $"Data Source={databasePath};Pooling=False");
                _ = builder.UseSetting("DiscWeave:StorageProvider", "Sqlite");
            });
            ILogger logger = host.Services.GetRequiredService<ILoggerFactory>()
                .CreateLogger("Microsoft.EntityFrameworkCore.Database.Command");

            Assert.False(logger.IsEnabled(LogLevel.Information));
            Assert.True(logger.IsEnabled(LogLevel.Warning));
        }
        finally
        {
            File.Delete(databasePath);
        }
    }
}
