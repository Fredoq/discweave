import type {
  CatalogState,
  EntityRating,
  RatingTargetType,
} from '../features/catalog/catalogApi'

export type RatingEdit = Readonly<{
  targetType: RatingTargetType
  targetId: string
  criterionId: string
  /** Undefined when the rating is cleared. */
  rating?: Readonly<{ value: number; standout: boolean }>
}>

const recordLists = {
  artist: 'artists',
  release: 'releases',
  track: 'tracks',
} as const

export function ratingEditKey(edit: RatingEdit) {
  return `${edit.targetType}:${edit.targetId}:${edit.criterionId}`
}

/** The edit that would put the rating back to what the catalog shows now. */
export function currentRating(
  state: CatalogState,
  edit: RatingEdit,
): RatingEdit {
  const current = (state.ratings ?? []).find((item) => isSame(item, edit))
  return {
    ...edit,
    rating: current && {
      value: current.value,
      standout: current.standout === true,
    },
  }
}

/** Changes one rating and its record; every other record keeps its identity. */
export function applyRatingEdit(
  state: CatalogState,
  edit: RatingEdit,
): CatalogState {
  const ratings = withRating(state.ratings ?? [], edit)
  const list = recordLists[edit.targetType as keyof typeof recordLists]
  if (!list) {
    return { ...state, ratings }
  }

  const records: { id: string; ratings?: EntityRating[] }[] = state[list]
  return {
    ...state,
    ratings,
    [list]: records.map((record) =>
      record.id === edit.targetId
        ? { ...record, ratings: withRating(record.ratings ?? [], edit) }
        : record,
    ),
  }
}

function withRating(ratings: EntityRating[], edit: RatingEdit) {
  const existing = ratings.find((item) => isSame(item, edit))
  if (!edit.rating) {
    return ratings.filter((item) => item !== existing)
  }

  const next: EntityRating = {
    id: existing?.id ?? `rating:${ratingEditKey(edit)}`,
    criterionId: edit.criterionId,
    targetType: edit.targetType,
    targetId: edit.targetId,
    ...edit.rating,
  }
  return existing
    ? ratings.map((item) => (item === existing ? next : item))
    : [...ratings, next]
}

function isSame(rating: EntityRating, edit: RatingEdit) {
  return (
    rating.targetType === edit.targetType &&
    rating.targetId === edit.targetId &&
    rating.criterionId === edit.criterionId
  )
}
