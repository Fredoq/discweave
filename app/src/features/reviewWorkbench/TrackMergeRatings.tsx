import { useId } from 'react'
import { ratingLabel } from '../ratings/ratingUtils'
import type { TrackMergeRatingChoice } from './trackMergeApi'

export function TrackMergeRatings({
  choices,
  selected,
  keeperId,
  disabled,
  recordLabel,
  onSelect,
}: Readonly<{
  choices: TrackMergeRatingChoice[]
  /** The record whose rating is kept, by criterion. */
  selected: Readonly<Record<string, string>>
  keeperId: string
  disabled: boolean
  recordLabel: (id: string) => string
  onSelect: (criterionId: string, trackId: string) => void
}>) {
  const groupName = useId()
  return (
    <section className="track-merge-group" aria-label="Ratings to keep">
      <h4>Ratings to keep</h4>
      <p className="track-merge-note">
        The records are rated differently. Choose the rating the kept record
        will have.
      </p>
      <div className="track-merge-ratings">
        {choices.map((choice) => (
          <fieldset key={choice.criterionId} disabled={disabled}>
            <legend>{choice.criterionName}</legend>
            {choice.options.map((option) => {
              const [trackId] = option.trackIds
              return (
                <label key={trackId}>
                  <input
                    type="radio"
                    name={`${groupName}-${choice.criterionId}`}
                    checked={selected[choice.criterionId] === trackId}
                    onChange={() => onSelect(choice.criterionId, trackId)}
                  />
                  <span>
                    <strong>
                      {ratingLabel(option.value, option.isStandout)}
                    </strong>{' '}
                    <span className="track-merge-note">
                      {option.trackIds
                        .map((id) =>
                          id === keeperId
                            ? `${recordLabel(id)} (kept)`
                            : recordLabel(id),
                        )
                        .join(', ')}
                    </span>
                  </span>
                </label>
              )
            })}
          </fieldset>
        ))}
      </div>
    </section>
  )
}
