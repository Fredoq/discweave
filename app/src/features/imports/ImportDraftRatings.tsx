import { Sparkles, X } from 'lucide-react'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type {
  RatingCriterion,
  RatingTargetType,
  ReleaseImportDraft,
  ReleaseImportDraftTrack,
} from '../catalog/catalogApi'
import { RatingMeterInput } from '../ratings/RatingMeter'
import {
  applyPendingDraftRatings,
  canRateDraftTrack,
  countDraftRatings,
  draftRatingsChangedEvent,
  emptyDraftRatings,
  loadDraftRatings,
  saveDraftRatings,
  withDraftRating,
  type DraftRatings,
  type DraftRatingValue,
} from './importRatings'
import './import-ratings.css'

type DraftRatingsContextValue = {
  createCatalogTracks: boolean
  ratings: DraftRatings
  releaseCriteria: RatingCriterion[]
  trackCriteria: RatingCriterion[]
  update: (ratings: DraftRatings) => void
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
  const value = useMemo<DraftRatingsContextValue>(
    () => ({
      createCatalogTracks,
      ratings,
      releaseCriteria: criteriaFor(criteria, 'release'),
      trackCriteria: criteriaFor(criteria, 'track'),
      update(next) {
        saveDraftRatings(draftId, next)
        setRatings(next)
      },
    }),
    [createCatalogTracks, criteria, draftId, ratings],
  )

  return (
    <DraftRatingsContext.Provider value={value}>
      {children}
    </DraftRatingsContext.Provider>
  )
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
              update({
                ...ratings,
                release: withDraftRating(ratings.release, criterion.id, rating),
              })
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
            onClick={() => update(emptyDraftRatings)}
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
  const { ratings, update } = context
  const title = track.title || 'Track'

  return (
    <RatingField
      compact={compact}
      label={`${title} ${criterion.name}`}
      name={showName ? criterion.name : undefined}
      rating={ratings.tracks[track.id]?.[criterion.id]}
      onChange={(rating) =>
        update({
          ...ratings,
          tracks: {
            ...ratings.tracks,
            [track.id]: withDraftRating(
              ratings.tracks[track.id] ?? {},
              criterion.id,
              rating,
            ),
          },
        })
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
  label,
  name,
  rating,
  onChange,
}: Readonly<{
  compact?: boolean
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
          <span>{rating ? `${rating.value} / 5` : 'Unrated'}</span>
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
          disabled={!rating}
          type="button"
          onClick={() => onChange(null)}
        >
          <X size={14} />
        </button>
      )}
    </div>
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

function ratingsSummary(count: number) {
  if (count === 0) {
    return 'Saved with the release when you confirm.'
  }

  return count === 1
    ? '1 rating is saved when you confirm.'
    : `${count} ratings are saved when you confirm.`
}
