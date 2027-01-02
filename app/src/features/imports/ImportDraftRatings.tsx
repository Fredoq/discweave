import { Sparkles, X } from 'lucide-react'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  loadRatingCriteria,
  loadTargetRatings,
  type EntityRating,
  type RatingCriterion,
  type RatingTargetType,
  type ReleaseImportDraft,
  type ReleaseImportDraftTrack,
} from '../catalog/catalogApi'
import { RatingMeterInput } from '../ratings/RatingMeter'
import {
  applyPendingDraftRatings,
  canRateDraftTrack,
  countDraftRatings,
  draftRatingSetFrom,
  draftRatingsChangedEvent,
  emptyDraftRatings,
  hasPlaceholderCriteria,
  linkedCatalogTrackId,
  loadDraftRatings,
  moveRatingsToRealCriteria,
  saveDraftRatings,
  withDraftRating,
  type DraftRatings,
  type DraftRatingSet,
  type DraftRatingValue,
} from './importRatings'
import './import-ratings.css'

type DraftRatingsContextValue = {
  createCatalogTracks: boolean
  /** Saved ratings of linked catalog tracks, keyed by catalog track id. */
  linkedRatings: Record<string, DraftRatingSet>
  loadLinkedRatings: (catalogTrackId: string) => void
  ratings: DraftRatings
  releaseCriteria: RatingCriterion[]
  trackCriteria: RatingCriterion[]
  update: (change: (current: DraftRatings) => DraftRatings) => void
}

const DraftRatingsContext = createContext<DraftRatingsContextValue | null>(null)

/** Holds the ratings set while reviewing a draft; they are saved on confirm. */
export function DraftRatingsProvider({
  children,
  createCatalogTracks,
  criteria,
  draftId,
}: Readonly<{
  children: ReactNode
  createCatalogTracks: boolean
  criteria: RatingCriterion[]
  draftId: string
}>) {
  const [ratings, setRatings] = useState(() => loadDraftRatings(draftId))
  const [linkedRatings, setLinkedRatings] = useState<
    Record<string, DraftRatingSet>
  >({})
  const activeCriteria = useRealCriteria(criteria, draftId, setRatings)
  const requestedLinks = useRef(new Set<string>())
  const pendingLinks = useRef(new Set<string>())
  function flushLinkedRatings() {
    const ids = [...pendingLinks.current]
    pendingLinks.current.clear()
    loadTargetRatings('track', ids).then(
      (items) => {
        const loaded = linkedRatingSets(ids, items)
        setLinkedRatings((current) => ({ ...current, ...loaded }))
      },
      () => {
        // The rows stay unrated; a later mount can try again.
        for (const id of ids) {
          requestedLinks.current.delete(id)
        }
      },
    )
  }

  const value = useMemo<DraftRatingsContextValue>(
    () => ({
      createCatalogTracks,
      linkedRatings,
      loadLinkedRatings(catalogTrackId) {
        if (requestedLinks.current.has(catalogTrackId)) {
          return
        }

        requestedLinks.current.add(catalogTrackId)
        pendingLinks.current.add(catalogTrackId)
        if (pendingLinks.current.size > 1) {
          return
        }

        // Rows mount together, so gather their tracks into one request.
        queueMicrotask(flushLinkedRatings)
      },
      ratings,
      releaseCriteria: criteriaFor(activeCriteria, 'release'),
      trackCriteria: criteriaFor(activeCriteria, 'track'),
      update(change) {
        // Rendering can lag behind quick clicks, so change what is stored.
        const next = change(loadDraftRatings(draftId))
        saveDraftRatings(draftId, next)
        setRatings(next)
      },
    }),
    [activeCriteria, createCatalogTracks, draftId, linkedRatings, ratings],
  )

  return (
    <DraftRatingsContext.Provider value={value}>
      {children}
    </DraftRatingsContext.Provider>
  )
}

/**
 * Imports opens without the full catalog, and until that loads the criteria
 * carry placeholder ids that match no saved rating. Load the real ones here.
 */
function useRealCriteria(
  criteria: RatingCriterion[],
  draftId: string,
  onRatingsMoved: (ratings: DraftRatings) => void,
) {
  const [realCriteria, setRealCriteria] = useState<RatingCriterion[] | null>(
    null,
  )
  const needsRealCriteria = hasPlaceholderCriteria(criteria)
  useEffect(() => {
    if (!needsRealCriteria) {
      return
    }

    let isCurrent = true
    loadRatingCriteria().then(
      (loaded) => {
        if (isCurrent) {
          moveRatingsToRealCriteria(draftId, loaded)
          onRatingsMoved(loadDraftRatings(draftId))
          setRealCriteria(loaded)
        }
      },
      () => {
        // Rating still works: confirm maps placeholder criteria by code.
      },
    )

    return () => {
      isCurrent = false
    }
  }, [draftId, needsRealCriteria, onRatingsMoved])

  return needsRealCriteria ? (realCriteria ?? criteria) : criteria
}

/** Release rating strip shown above the tracklist. */
export function ReleaseRatingBar() {
  const context = useContext(DraftRatingsContext)
  if (!context || context.releaseCriteria.length === 0) {
    return null
  }

  const { ratings, releaseCriteria, update } = context
  const count = countDraftRatings(ratings)

  return (
    <section aria-label="Release rating" className="import-release-rating">
      <div className="import-release-rating-fields">
        <span className="import-release-rating-label">Release rating</span>
        {releaseCriteria.map((criterion) => (
          <RatingField
            key={criterion.id}
            label={`Release ${criterion.name}`}
            name={criterion.name}
            rating={ratings.release[criterion.id]}
            onChange={(rating) =>
              update((current) => ({
                ...current,
                release: withDraftRating(current.release, criterion.id, rating),
              }))
            }
          />
        ))}
      </div>
      <p className="import-release-rating-summary">
        {ratingsSummary(count)}
        {count > 0 ? (
          <button
            className="button button-secondary"
            type="button"
            onClick={() => update(() => emptyDraftRatings)}
          >
            Clear ratings
          </button>
        ) : null}
      </p>
    </section>
  )
}

/** Compact rating for a tracklist row: the first track criterion only. */
export function TrackRowRating({
  track,
}: Readonly<{ track: ReleaseImportDraftTrack }>) {
  const context = useContext(DraftRatingsContext)
  const criterion = context?.trackCriteria[0]
  if (!context || !criterion) {
    return null
  }

  if (!canRateDraftTrack(track, context.createCatalogTracks)) {
    return (
      <span
        className="import-track-row-rating is-unrated"
        title="Release-only rows have no rating"
      >
        —
      </span>
    )
  }

  return (
    <span className="import-track-row-rating">
      <TrackCriterionField
        compact
        criterion={criterion}
        track={track}
        context={context}
      />
    </span>
  )
}

/** All track criteria for the selected track, in the details panel. */
export function TrackRatingDetails({
  track,
}: Readonly<{ track: ReleaseImportDraftTrack }>) {
  const context = useContext(DraftRatingsContext)
  if (
    !context ||
    context.trackCriteria.length === 0 ||
    !canRateDraftTrack(track, context.createCatalogTracks)
  ) {
    return null
  }

  return (
    <section aria-label="Track rating" className="import-track-rating-details">
      {context.trackCriteria.map((criterion) => (
        <TrackCriterionField
          key={criterion.id}
          context={context}
          criterion={criterion}
          showName
          track={track}
        />
      ))}
    </section>
  )
}

function TrackCriterionField({
  compact = false,
  context,
  criterion,
  showName = false,
  track,
}: Readonly<{
  compact?: boolean
  context: DraftRatingsContextValue
  criterion: RatingCriterion
  showName?: boolean
  track: ReleaseImportDraftTrack
}>) {
  const { linkedRatings, loadLinkedRatings, ratings, update } = context
  const title = track.title || 'Track'
  const linkedTrackId = linkedCatalogTrackId(track)
  useEffect(() => {
    if (linkedTrackId) {
      loadLinkedRatings(linkedTrackId)
    }
  }, [linkedTrackId, loadLinkedRatings])
  // A linked row starts from the existing track's rating. Only a rating set
  // here is written on confirm, so leaving it as is keeps the track's rating.
  const draftRating = ratings.tracks[track.id]?.[criterion.id]
  const linkedRating = linkedTrackId
    ? linkedRatings[linkedTrackId]?.[criterion.id]
    : undefined

  return (
    <RatingField
      compact={compact}
      isFromLinkedTrack={!draftRating && Boolean(linkedRating)}
      label={`${title} ${criterion.name}`}
      name={showName ? criterion.name : undefined}
      rating={draftRating ?? linkedRating}
      onChange={(rating) =>
        update((current) => ({
          ...current,
          tracks: {
            ...current.tracks,
            [track.id]: withDraftRating(
              current.tracks[track.id] ?? {},
              criterion.id,
              rating,
            ),
          },
        }))
      }
    />
  )
}

/** Ratings that failed after confirm stay stored, so offer to write them again. */
export function ImportRatingsRetry({
  draft,
}: Readonly<{ draft: ReleaseImportDraft }>) {
  const [ratings, setRatings] = useState(() => loadDraftRatings(draft.id))
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    function reload(event: Event) {
      const detail = (event as CustomEvent<{ draftId?: string }>).detail
      if (detail?.draftId === draft.id) {
        setRatings(loadDraftRatings(draft.id))
      }
    }

    // Confirm writes the ratings after this panel mounts, so follow storage.
    window.addEventListener(draftRatingsChangedEvent, reload)
    return () => window.removeEventListener(draftRatingsChangedEvent, reload)
  }, [draft.id])
  const count = countDraftRatings(ratings)
  if (
    draft.status !== 'confirmed' ||
    count === 0 ||
    !draft.confirmedReleaseId
  ) {
    return null
  }

  async function retry() {
    setIsPending(true)
    const nextError = await applyPendingDraftRatings(
      draft,
      draft.confirmedReleaseId,
    )
    setIsPending(false)
    setError(nextError ?? '')
    setRatings(loadDraftRatings(draft.id))
  }

  return (
    <section aria-label="Ratings" className="panel import-ratings-retry">
      <p className="imports-status">
        {count === 1
          ? '1 rating set during import is not saved yet.'
          : `${count} ratings set during import are not saved yet.`}
      </p>
      {error ? (
        <p className="imports-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="imports-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={() => {
            saveDraftRatings(draft.id, emptyDraftRatings)
            setRatings(emptyDraftRatings)
          }}
        >
          Discard
        </button>
        <button
          className="button button-primary"
          disabled={isPending}
          type="button"
          onClick={() => {
            void retry()
          }}
        >
          Retry ratings
        </button>
      </div>
    </section>
  )
}

function RatingField({
  compact = false,
  isFromLinkedTrack = false,
  label,
  name,
  rating,
  onChange,
}: Readonly<{
  compact?: boolean
  isFromLinkedTrack?: boolean
  label: string
  name?: string
  rating?: DraftRatingValue
  onChange: (rating: DraftRatingValue | null) => void
}>) {
  const standout = rating?.standout === true

  return (
    <div
      className={
        compact ? 'import-rating-field is-compact' : 'import-rating-field'
      }
    >
      {name ? (
        <span className="import-rating-name">
          <strong>{name}</strong>
          <span>{ratingCaption(rating, isFromLinkedTrack)}</span>
        </span>
      ) : null}
      <RatingMeterInput
        ariaLabel={`${label} rating`}
        compact={compact}
        standout={standout}
        value={rating?.value}
        onRate={(value, nextStandout) =>
          onChange({ value, standout: nextStandout })
        }
      />
      <button
        aria-label={`${label} standout`}
        aria-pressed={standout}
        className="button button-secondary rating-standout-toggle"
        disabled={rating?.value !== 5}
        title="Mark an exceptional 5 as standout"
        type="button"
        onClick={() => onChange({ value: 5, standout: !standout })}
      >
        <Sparkles size={14} aria-hidden="true" />
        {compact ? null : 'Standout'}
      </button>
      {compact ? null : (
        <button
          aria-label={`Clear ${label} rating`}
          className="icon-button import-rating-clear"
          disabled={!rating || isFromLinkedTrack}
          title={
            isFromLinkedTrack ? 'The linked track keeps this rating' : undefined
          }
          type="button"
          onClick={() => onChange(null)}
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}

function linkedRatingSets(
  ids: string[],
  items: EntityRating[],
): Record<string, DraftRatingSet> {
  return Object.fromEntries(
    ids.map((id) => [
      id,
      draftRatingSetFrom(items.filter((item) => item.targetId === id)),
    ]),
  )
}

function criteriaFor(
  criteria: RatingCriterion[],
  targetType: RatingTargetType,
) {
  return criteria
    .filter(
      (criterion) =>
        criterion.isActive && criterion.targetTypes.includes(targetType),
    )
    .sort(
      (left, right) =>
        left.sortOrder - right.sortOrder || left.name.localeCompare(right.name),
    )
}

function ratingCaption(
  rating: DraftRatingValue | undefined,
  isFromLinkedTrack: boolean,
) {
  if (!rating) {
    return 'Unrated'
  }

  return isFromLinkedTrack
    ? `${rating.value} / 5 · linked track`
    : `${rating.value} / 5`
}

function ratingsSummary(count: number) {
  if (count === 0) {
    return 'Saved with the release when you confirm.'
  }

  return count === 1
    ? '1 rating is saved when you confirm.'
    : `${count} ratings are saved when you confirm.`
}
