using DiscWeave.Domain.SharedKernel.Ids;
using DiscWeave.Domain.SharedKernel.Interfaces;
using DiscWeave.Domain.SharedKernel.Validation;

namespace DiscWeave.Domain.Catalog;

public sealed class Track : IEntity<TrackId>, ICreditTarget
{
    private readonly List<ExternalSourceReference> _externalSources = [];
    private readonly List<Genre> _genres = [];
    private readonly List<Tag> _tags = [];

    private Track()
    {
        Title = string.Empty;
        Details = TrackDetails.Empty;
        Metadata = TrackMetadata.Empty;
    }

    private Track(
        CollectionId collectionId,
        TrackId id,
        string title,
        TrackDetails details,
        TrackMetadata metadata,
        Cataloging cataloging,
        IReadOnlyList<ExternalSourceReference>? externalSources = null)
    {
        CollectionId = collectionId;
        Id = id;
        Title = title;
        HasNoTitle = UntitledTrackTitle.IsPlaceholder(title);
        Details = details;
        Metadata = metadata;
        _externalSources = [.. externalSources ?? []];
        _genres = [.. cataloging.Genres];
        _tags = [.. cataloging.Tags];
    }

    public CollectionId CollectionId { get; private set; }

    public TrackId Id { get; private set; }

    public string Title { get; private set; }

    /// <summary>
    /// Marks a track that has no real title. <see cref="Title"/> keeps the written
    /// text, so file names, tags, and exports do not depend on this marker.
    /// </summary>
    public bool HasNoTitle { get; private set; }

    public string DisplayName => Title;

    public TrackDetails Details { get; private set; }

    public TrackMetadata Metadata { get; private set; }

    public IReadOnlyList<ExternalSourceReference> ExternalSources => _externalSources.AsReadOnly();

    public Cataloging Cataloging
    {
        get
        {
            Cataloging cataloging = _genres.Aggregate(Cataloging.Empty, (current, genre) => current.WithGenre(genre));

            return _tags.Aggregate(cataloging, (current, tag) => current.WithTag(tag));
        }
    }

    public static Track Create(CollectionId collectionId, TrackId id, string title)
    {
        return new Track(
            collectionId,
            id,
            Guard.RequiredText(title, nameof(title), "track.title_required"),
            TrackDetails.Empty,
            TrackMetadata.Empty,
            Cataloging.Empty);
    }

    /// <summary>
    /// Renames the track. New text decides whether the track has a title; unchanged
    /// text keeps the current marker.
    /// </summary>
    public void Rename(string title)
    {
        string normalized = Guard.RequiredText(title, nameof(title), "track.title_required");
        Rename(normalized, normalized == Title ? HasNoTitle : UntitledTrackTitle.IsPlaceholder(normalized));
    }

    public void Rename(string title, bool hasNoTitle)
    {
        Title = Guard.RequiredText(title, nameof(title), "track.title_required");
        HasNoTitle = hasNoTitle;
    }

    public void UpdateDetails(TrackDetails details)
    {
        ArgumentNullException.ThrowIfNull(details);

        Details = details;
    }

    public void UpdateMetadata(TrackMetadata metadata)
    {
        ArgumentNullException.ThrowIfNull(metadata);

        Metadata = metadata;
    }

    public void UpdateCataloging(Cataloging cataloging)
    {
        ArgumentNullException.ThrowIfNull(cataloging);

        _genres.Clear();
        _genres.AddRange(cataloging.Genres);
        _tags.Clear();
        _tags.AddRange(cataloging.Tags);
    }

    public void ReplaceExternalSources(IReadOnlyList<ExternalSourceReference> externalSources)
    {
        ExternalSourceReferences.Replace(_externalSources, externalSources);
    }

    public void UnionExternalSources(IReadOnlyCollection<ExternalSourceReference> authoritativeSources)
    {
        ExternalSourceReferences.Union(_externalSources, authoritativeSources);
    }

    public Track WithDetails(TrackDetails details)
    {
        ArgumentNullException.ThrowIfNull(details);

        return new Track(CollectionId, Id, Title, details, Metadata, Cataloging, _externalSources) { HasNoTitle = HasNoTitle };
    }

    public Track WithDuration(TimeSpan duration)
    {
        return WithDetails(Details.WithDuration(duration));
    }

    public Track WithCataloging(Cataloging cataloging)
    {
        ArgumentNullException.ThrowIfNull(cataloging);

        return new Track(CollectionId, Id, Title, Details, Metadata, cataloging, _externalSources) { HasNoTitle = HasNoTitle };
    }
}
