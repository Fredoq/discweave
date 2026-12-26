import type {
  TrackMergeRatingChoice,
  TrackMergeSelection,
} from './trackMergeApi'

/** Preselects the keeper's own rating; an unrated keeper leaves the choice open. */
export function keeperRatings(
  choices: TrackMergeRatingChoice[],
  keeperId: string,
): Record<string, string> {
  return Object.fromEntries(
    choices.flatMap((choice) => {
      const own = choice.options.find((option) =>
        option.trackIds.includes(keeperId),
      )
      return own ? [[choice.criterionId, own.trackIds[0]]] : []
    }),
  )
}

export function validRatingChoices(
  value: unknown,
  selection: TrackMergeSelection,
): value is TrackMergeRatingChoice[] {
  const selected = new Set([
    selection.keeperTrackId,
    ...selection.duplicateTrackIds,
  ])
  return (
    Array.isArray(value) &&
    value.every((choice: Partial<TrackMergeRatingChoice> | null) => {
      if (
        typeof choice?.criterionId !== 'string' ||
        typeof choice.criterionName !== 'string' ||
        !Array.isArray(choice.options) ||
        choice.options.length < 2
      )
        return false
      return choice.options.every(
        (option: Partial<TrackMergeRatingChoice['options'][number]> | null) =>
          Number.isInteger(option?.value) &&
          typeof option?.isStandout === 'boolean' &&
          Array.isArray(option.trackIds) &&
          option.trackIds.length > 0 &&
          option.trackIds.every((id) => selected.has(id)),
      )
    })
  )
}
