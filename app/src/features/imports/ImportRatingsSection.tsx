import { Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import type {
  RatingCriterion,
  RatingTargetType,
  ReleaseImportDraft,
} from '../catalog/catalogApi'
import { RatingMeterInput } from '../ratings/RatingMeter'
import {
  applyPendingDraftRatings,
  canRateDraftTrack,
  countDraftRatings,
  emptyDraftRatings,
  loadDraftRatings,
  saveDraftRatings,
  withDraftRating,
  type DraftRatings,
  type DraftRatingSet,
  type DraftRatingValue,
} from './importRatings'
import './import-ratings.css'

export function ImportRatingsSection({
  criteria,
  draft,
}: Readonly<{ criteria: RatingCriterion[]; draft: ReleaseImportDraft }>) {
  const [ratings, setRatings] = useState<DraftRatings>(() =>
    loadDraftRatings(draft.id),
  )
  const releaseCriteria = criteriaFor(criteria, 'release')
  const trackCriteria = criteriaFor(criteria, 'track')
  const createCatalogTracks = draft.createCatalogTracks ?? true
  const tracks = draft.tracks.filter((track) => !track.isSkipped)

  if (draft.status === 'confirmed') {
    return (
      <PendingRatingsRetry
        draft={draft}
        ratings={ratings}
        onChange={setRatings}
      />
    )
  }

  if (criteria.length === 0) {
    return null
  }

  function update(next: DraftRatings) {
    saveDraftRatings(draft.id, next)
    setRatings(next)
  }

  function rateRelease(criterionId: string, rating: DraftRatingValue | null) {
    update({
      ...ratings,
      release: withDraftRating(ratings.release, criterionId, rating),
    })
  }

  function rateTrack(
    trackId: string,
    criterionId: string,
    rating: DraftRatingValue | null,
  ) {
    update({
      ...ratings,
      tracks: {
        ...ratings.tracks,
        [trackId]: withDraftRating(
          ratings.tracks[trackId] ?? {},
          criterionId,
          rating,
        ),
      },
    })
  }

  const count = countDraftRatings(ratings)

  return (
    <section
      aria-label="Ratings"
      className="release-form-section imports-track-section import-ratings"
    >
      <div className="release-form-section-header">
        <div>
          <h3>Ratings</h3>
          <p>{ratingsSummary(count)}</p>
        </div>
        {count > 0 ? (
          <div className="release-section-actions">
            <button
              className="button button-secondary"
              type="button"
              onClick={() => update(emptyDraftRatings)}
            >
              <X size={16} /> Clear ratings
            </button>
          </div>
        ) : null}
      </div>

      {releaseCriteria.length > 0 ? (
        <div className="import-ratings-release">
          {releaseCriteria.map((criterion) => (
            <RatingField
              key={criterion.id}
              heading="Release"
              label={`Release ${criterion.name}`}
              name={criterion.name}
              rating={ratings.release[criterion.id]}
              onChange={(rating) => rateRelease(criterion.id, rating)}
            />
          ))}
        </div>
      ) : null}

      {trackCriteria.length > 0 && tracks.length > 0 ? (
        <table className="import-ratings-tracks">
          <thead>
            <tr>
              <th scope="col">No.</th>
              <th scope="col">Track</th>
              {trackCriteria.map((criterion) => (
                <th key={criterion.id} scope="col">
                  {criterion.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tracks.map((track) => {
              const isRateable = canRateDraftTrack(track, createCatalogTracks)
              const set: DraftRatingSet = ratings.tracks[track.id] ?? {}

              return (
                <tr key={track.id}>
                  <td className="import-ratings-position">
                    {track.position ?? ''}
                  </td>
                  <td className="import-ratings-title">{track.title}</td>
                  {trackCriteria.map((criterion) => (
                    <td key={criterion.id}>
                      {isRateable ? (
                        <RatingField
                          compact
                          label={`${track.title} ${criterion.name}`}
                          rating={set[criterion.id]}
                          onChange={(rating) =>
                            rateTrack(track.id, criterion.id, rating)
                          }
                        />
                      ) : (
                        <span className="import-ratings-muted">
                          Release-only row
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : null}
    </section>
  )
}

// Ratings that failed after confirm stay stored, so offer to write them again.
function PendingRatingsRetry({
  draft,
  ratings,
  onChange,
}: Readonly<{
  draft: ReleaseImportDraft
  ratings: DraftRatings
  onChange: (ratings: DraftRatings) => void
}>) {
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState('')
  const count = countDraftRatings(ratings)
  if (count === 0 || !draft.confirmedReleaseId) {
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
    onChange(loadDraftRatings(draft.id))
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
            onChange(emptyDraftRatings)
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
  heading,
  label,
  name,
  rating,
  onChange,
}: Readonly<{
  compact?: boolean
  heading?: string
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
        <div className="rating-row-label">
          <strong>{heading ?? name}</strong>
          <span>
            {heading ? `${name}: ` : ''}
            {rating ? `${rating.value} / 5` : 'Unrated'}
          </span>
        </div>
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
      <button
        aria-label={`Clear ${label} rating`}
        className="icon-button import-rating-clear"
        disabled={!rating}
        type="button"
        onClick={() => onChange(null)}
      >
        <X size={14} />
      </button>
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
    return 'Rate the release and its tracks; ratings are saved when you confirm.'
  }

  return count === 1
    ? '1 rating is saved when you confirm.'
    : `${count} ratings are saved when you confirm.`
}
