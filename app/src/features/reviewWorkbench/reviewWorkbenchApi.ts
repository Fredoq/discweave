import type { DateAddedSort } from '../catalog/dateAddedSort'
import { getJson, postEmpty, sendJson } from '../catalog/api/httpClient'

export type ReviewWorkbenchCategory =
  | 'duplicateCandidates'
  | 'missingMetadata'
  | 'formatGaps'
  | 'relationGaps'

export type ReviewWorkbenchFocus = 'actionable' | 'optional' | 'all'

export type ReviewWorkbenchState =
  | 'open'
  | 'dismissed'
  | 'resolved'
  | 'reopened'

export type ReviewWorkbenchStateFilter = ReviewWorkbenchState | 'active'

export type ReviewWorkbenchUpdateState = 'dismissed' | 'reopened'

export type ReviewWorkbenchNavigationTarget = {
  id: string
  kind: string
  path: string
}

export type ReviewWorkbenchTarget = {
  id: string
  kind: string
  title: string
  subtitle?: string | null
  navigationTarget?: ReviewWorkbenchNavigationTarget | null
}

export type ReviewWorkbenchStackRoot = Readonly<{
  trackId: string
  title: string
  isOriginal: boolean
  hasMembers: boolean
}>

export type ReviewWorkbenchStackTrack = Readonly<{
  trackId: string
  canJoinStack: boolean
  root?: ReviewWorkbenchStackRoot | null
}>

export type ReviewWorkbenchStackMember = Readonly<{
  trackId: string
  title: string
  relationTypeCode: string
  remixers?: string | null
}>

export type ReviewWorkbenchStackReview = Readonly<{
  sourceTrackId?: string | null
  suggestedRelationTypeCode?: string | null
  suggestedOriginalTrackId?: string | null
  /** Members that move with a source that is the root of its own stack. */
  sourceMembers?: readonly ReviewWorkbenchStackMember[]
  relationTypes: readonly Readonly<{ code: string; name: string }>[]
  tracks: readonly ReviewWorkbenchStackTrack[]
}>

export type ReviewWorkbenchItem = {
  releaseDateReviewReleaseId?: string | null
  stackReview?: ReviewWorkbenchStackReview | null
  stableKey: string
  focus: Exclude<ReviewWorkbenchFocus, 'all'>
  category: ReviewWorkbenchCategory
  subtype: string
  title: string
  state: ReviewWorkbenchState
  reason: string
  sourceDetector: string
  targets: ReviewWorkbenchTarget[]
  lastSeenAt?: string | null
  updatedAt?: string | null
  navigationTarget?: ReviewWorkbenchNavigationTarget | null
}

export type ReviewWorkbenchSummary = {
  active: number
  open: number
  reopened: number
  dismissed: number
  resolved: number
}

export type ReviewWorkbenchRefreshResponse = {
  generatedSignals: number
  created: number
  updated: number
  systemResolved: number
  summary: ReviewWorkbenchSummary
}

export type ReviewWorkbenchCategoryCounts = Record<
  ReviewWorkbenchCategory,
  number
>

export const emptyReviewWorkbenchCategoryCounts: ReviewWorkbenchCategoryCounts =
  {
    duplicateCandidates: 0,
    missingMetadata: 0,
    formatGaps: 0,
    relationGaps: 0,
  }

export type ReviewWorkbenchListResponse = {
  categoryCounts: ReviewWorkbenchCategoryCounts
  items: ReviewWorkbenchItem[]
  limit: number
  offset: number
  total: number
  summary: ReviewWorkbenchSummary
}

export type LoadReviewWorkbenchItemsParams = {
  focus?: ReviewWorkbenchFocus
  sort?: DateAddedSort
  category?: ReviewWorkbenchCategory
  state?: ReviewWorkbenchStateFilter
  limit?: number
  offset?: number
}

const reviewWorkbenchBasePath = '/api/review-workbench'
const defaultReviewWorkbenchLimit = 100

export async function refreshReviewWorkbench(): Promise<ReviewWorkbenchRefreshResponse> {
  return postEmpty<ReviewWorkbenchRefreshResponse>(
    `${reviewWorkbenchBasePath}/refresh`,
  )
}

export async function loadReviewWorkbenchItems({
  category,
  focus = 'all',
  limit = defaultReviewWorkbenchLimit,
  offset = 0,
  state = 'active',
  sort,
}: LoadReviewWorkbenchItemsParams = {}): Promise<ReviewWorkbenchListResponse> {
  const params = new URLSearchParams()
  if (category) {
    params.set('category', category)
  }
  if (sort && sort !== 'default') params.set('sort', sort)
  params.set('state', state)
  params.set('focus', focus)
  params.set('limit', String(limit))
  params.set('offset', String(offset))

  return (
    (await getJson<ReviewWorkbenchListResponse>(
      `${reviewWorkbenchBasePath}/items?${params.toString()}`,
    )) ?? {
      items: [],
      limit,
      offset,
      total: 0,
      summary: emptyReviewWorkbenchSummary(),
      categoryCounts: emptyReviewWorkbenchCategoryCounts,
    }
  )
}

export async function updateReviewWorkbenchItemState(
  stableKey: string,
  state: ReviewWorkbenchUpdateState,
): Promise<ReviewWorkbenchItem> {
  return sendJson<ReviewWorkbenchItem>(
    `${reviewWorkbenchBasePath}/items/${encodeURIComponent(stableKey)}/state`,
    'PATCH',
    { state },
  )
}

function emptyReviewWorkbenchSummary(): ReviewWorkbenchSummary {
  return {
    active: 0,
    dismissed: 0,
    open: 0,
    reopened: 0,
    resolved: 0,
  }
}
