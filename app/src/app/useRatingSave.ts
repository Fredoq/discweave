import {
  startTransition,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from 'react'
import {
  CatalogApiError,
  deleteRating,
  fetchRatingAverages,
  upsertRating,
  type CatalogState,
} from '../features/catalog/catalogApi'
import { catalogErrorMessage } from './catalogErrorMessage'
import {
  applyRatingEdit,
  currentRating,
  ratingEditKey,
  type RatingEdit,
} from './catalogRatingState'

type SavedRating = {
  /** What the collector chose last. */
  latest: RatingEdit
  /** What the server is known to hold; a failed save returns to it. */
  confirmed: RatingEdit
  pending: number
  settledAt: number
  queue: Promise<void>
}

type Options = {
  catalog: CatalogState
  onLogout: () => void
  setCatalog: Dispatch<SetStateAction<CatalogState>>
  setCatalogSearchRefreshKey: Dispatch<SetStateAction<number>>
  setActionStatus: Dispatch<SetStateAction<string | null>>
  setCatalogError: Dispatch<SetStateAction<string | null>>
}

/**
 * Shows a rating at once and saves it in the background. Only the computed
 * averages are read again, because a full reload takes seconds in a large collection.
 * Updates are transitions, so rendering a long list does not block the next click.
 */
export function useRatingSave({
  catalog,
  onLogout,
  setCatalog,
  setCatalogSearchRefreshKey,
  setActionStatus,
  setCatalogError,
}: Options) {
  const saves = useRef(new Map<string, SavedRating>())
  const clock = useRef(0)
  const averagesRequest = useRef(0)
  const averages = useRef<{
    requestedAt: number
    items: NonNullable<CatalogState['ratingAverages']>
  } | null>(null)
  const isMounted = useRef(true)
  useEffect(() => {
    isMounted.current = true
    return () => {
      isMounted.current = false
    }
  }, [])

  async function saveRating(edit: RatingEdit) {
    const key = ratingEditKey(edit)
    let entry = saves.current.get(key)
    // An entry outlives its save: the rendered catalog can lag behind it.
    if (!entry) {
      entry = {
        latest: edit,
        confirmed: currentRating(catalog, edit),
        pending: 0,
        settledAt: 0,
        queue: Promise.resolve(),
      }
      saves.current.set(key, entry)
    }
    const save = entry
    save.latest = edit
    save.pending += 1
    startTransition(() => {
      setActionStatus(null)
      setCatalogError(null)
      setCatalog((state) => applyRatingEdit(state, edit))
    })

    // Saves of one rating go out in click order, so the last click wins.
    const request = save.queue.then(() => persist(edit))
    save.queue = request.catch(() => undefined)
    try {
      await request
      save.confirmed = edit
    } catch (error) {
      if (!isMounted.current) return
      if (error instanceof CatalogApiError && error.status === 401) {
        onLogout()
        return
      }
      const isLatest = save.latest === edit
      // A newer choice is on its way, so this failure no longer matters.
      if (!isLatest) return
      save.latest = save.confirmed
      startTransition(() => {
        setCatalog((state) => applyRatingEdit(state, save.confirmed))
        setCatalogError(catalogErrorMessage(error))
      })
      return
    } finally {
      save.pending -= 1
      clock.current += 1
      save.settledAt = clock.current
    }

    if (!isMounted.current) return
    startTransition(() => {
      setActionStatus(edit.rating ? 'Rating saved.' : 'Rating cleared.')
      setCatalogSearchRefreshKey((value) => value + 1)
    })
    await refreshAverages()
  }

  async function refreshAverages() {
    averagesRequest.current += 1
    const request = averagesRequest.current
    const requestedAt = clock.current
    try {
      const ratingAverages = await fetchRatingAverages()
      if (isMounted.current && request === averagesRequest.current) {
        averages.current = { requestedAt, items: ratingAverages }
        startTransition(() =>
          setCatalog((state) => ({ ...state, ratingAverages })),
        )
      }
    } catch (error) {
      // The rating is saved; old averages stay until the next load.
      if (
        isMounted.current &&
        error instanceof CatalogApiError &&
        error.status === 401
      )
        onLogout()
    }
  }

  /**
   * Loads the catalog and keeps ratings and averages that changed while it was
   * loading, because the loaded snapshot can be older than they are.
   */
  async function loadWithRatings(load: () => Promise<CatalogState>) {
    const startedAt = clock.current
    const loaded = await load()
    const newer = averages.current
    const snapshot =
      newer && newer.requestedAt > startedAt
        ? { ...loaded, ratingAverages: newer.items }
        : loaded
    let merged = snapshot
    for (const [key, save] of saves.current) {
      if (save.pending > 0 || save.settledAt > startedAt) {
        merged = applyRatingEdit(merged, save.latest)
      } else {
        saves.current.set(key, {
          ...save,
          confirmed: currentRating(loaded, save.latest),
        })
      }
    }
    return merged
  }

  return { saveRating, loadWithRatings }
}

function persist({ targetType, targetId, criterionId, rating }: RatingEdit) {
  return rating
    ? upsertRating(
        targetType,
        targetId,
        criterionId,
        rating.value,
        rating.standout,
      )
    : deleteRating(targetType, targetId, criterionId)
}
