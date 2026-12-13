import { getAllPages } from './httpClient'
import { getInitialCatalogStateForTests } from './testCatalogStore'
import type {
  EntityRating,
  RatingTargetType,
  RatingValueDto,
} from './catalogTypes'

/** Loads the saved ratings of one rated entity. */
export async function loadTargetRatings(
  targetType: RatingTargetType,
  targetId: string,
): Promise<EntityRating[]> {
  const testState = getInitialCatalogStateForTests()
  if (testState) {
    return (testState.ratings ?? []).filter(
      (rating) =>
        rating.targetType === targetType && rating.targetId === targetId,
    )
  }

  const response = await getAllPages<RatingValueDto>('/api/ratings', {
    targetType,
    targetId,
  })

  return response.items
}
