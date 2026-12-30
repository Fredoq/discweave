using DiscWeave.Application.ExternalMetadata;
using DiscWeave.Application.Security;
using DiscWeave.Infrastructure.Persistence;

namespace DiscWeave.Api.Features.Labels;

public sealed record LabelDiscogsCatalogServices(
    DiscWeaveDbContext Context,
    ICurrentCollection Collection,
    LabelDiscogsPreferencesStore Preferences,
    ConfirmedDiscogsMatchesStore ConfirmedMatches,
    IDiscogsLabelCatalogProvider Provider);
