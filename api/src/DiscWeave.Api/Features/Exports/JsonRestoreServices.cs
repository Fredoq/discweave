using DiscWeave.Api.Features.Labels;
using DiscWeave.Application.Persistence;
using DiscWeave.Infrastructure.Backups;
using DiscWeave.Infrastructure.Persistence;

namespace DiscWeave.Api.Features.Exports;

public sealed record JsonRestoreServices(
    DiscWeaveDbContext Context,
    IUnitOfWork UnitOfWork,
    IDatabaseBackupService Backups,
    FollowedLabelsStore FollowedLabels);
