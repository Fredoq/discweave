import type {
  ReviewWorkbenchItem,
  ReviewWorkbenchStackMember,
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

/** Members that move with the source; empty when it has no stack of its own. */
export function stackMembersToMove(
  review: ReviewWorkbenchStackReview,
  sourceTrackId: string,
): readonly ReviewWorkbenchStackMember[] {
  return review.sourceTrackId === sourceTrackId
    ? (review.sourceMembers ?? [])
    : []
}

export function stackReviewTrackIds(item: ReviewWorkbenchItem) {
  return item.stackReview?.tracks.map((track) => track.trackId) ?? []
}

/** The suggestion of a relation gap; duplicate issues have no known source. */
export function stackSuggestion(item: ReviewWorkbenchItem) {
  const review = item.stackReview
  const sourceTrackId = review?.sourceTrackId
  if (!review || !sourceTrackId) return null
  const canMoveStack =
    stackMembersToMove(review, sourceTrackId).length > 0 &&
    review.relationTypes.length > 0 &&
    stackOriginals(review, sourceTrackId).length > 0
  return canMoveStack || canBecomeStackMember(review, sourceTrackId)
    ? { review, sourceTrackId }
    : null
}

export function stackActionLabel(
  originals: readonly StackOriginal[],
  movesStack: boolean,
) {
  return movesStack || originals.some((original) => original.root.hasMembers)
    ? 'Add to stack'
    : 'Create stack'
}
