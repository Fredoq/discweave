import type {
  ReviewWorkbenchItem,
  ReviewWorkbenchStackReview,
  ReviewWorkbenchStackRoot,
} from './reviewWorkbenchApi'

export type StackOriginal = Readonly<{
  trackId: string
  root: ReviewWorkbenchStackRoot
}>

/** Tracks whose stack the source can join. */
export function stackOriginals(
  review: ReviewWorkbenchStackReview,
  sourceTrackId: string,
): StackOriginal[] {
  return review.tracks.flatMap(({ trackId, root }) =>
    trackId !== sourceTrackId && root && root.trackId !== sourceTrackId
      ? [{ trackId, root }]
      : [],
  )
}

/** Duplicate issues suggest nothing, so there only a single original is preselected. */
export function initialOriginalId(
  review: ReviewWorkbenchStackReview,
  originals: readonly StackOriginal[],
) {
  if (review.sourceTrackId) return review.suggestedOriginalTrackId ?? ''
  return originals.length === 1 ? originals[0].trackId : ''
}

export function canBecomeStackMember(
  review: ReviewWorkbenchStackReview | null | undefined,
  trackId: string,
) {
  return Boolean(
    review?.relationTypes.length &&
    review.tracks.some(
      (track) => track.trackId === trackId && track.canJoinStack,
    ) &&
    stackOriginals(review, trackId).length > 0,
  )
}

export function stackReviewTrackIds(item: ReviewWorkbenchItem) {
  return item.stackReview?.tracks.map((track) => track.trackId) ?? []
}

/** The suggestion of a relation gap; duplicate issues have no known source. */
export function stackSuggestion(item: ReviewWorkbenchItem) {
  const review = item.stackReview
  const sourceTrackId = review?.sourceTrackId
  return review && sourceTrackId && canBecomeStackMember(review, sourceTrackId)
    ? { review, sourceTrackId }
    : null
}

export function stackActionLabel(originals: readonly StackOriginal[]) {
  return originals.some((original) => original.root.hasMembers)
    ? 'Add to stack'
    : 'Create stack'
}
