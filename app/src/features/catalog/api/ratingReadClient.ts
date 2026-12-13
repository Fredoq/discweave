import { getAllPages } from './httpClient'
import { getInitialCatalogStateForTests } from './testCatalogStore'
import type {
  EntityRating,
  RatingTargetType,
  RatingValueDto,
} from './catalogTypes'

/** Loads the saved ratings of the given entities of one type in one request. */
export async function loadTargetRatings(
  targetType: RatingTargetType,
  targetIds: readonly string[],
): Promise<EntityRating[]> {
  const wanted = new Set(targetIds)
  if (wanted.size === 0) {
    return []
  }

  const testState = getInitialCatalogStateForTests()
  if (testState) {
    return (testState.ratings ?? []).filter(
      (rating) =>
        rating.targetType === targetType && wanted.has(rating.targetId),
    )
  }

  // The API filters by one target id at most, so read the whole type once
  // for several targets instead of one request per target.
  const params: Record<string, string> = { targetType }
  if (wanted.size === 1) {
    params.targetId = [...wanted][0]
  }

  const response = await getAllPages<RatingValueDto>('/api/ratings', params)
  return response.items.filter((rating) => wanted.has(rating.targetId))
}
