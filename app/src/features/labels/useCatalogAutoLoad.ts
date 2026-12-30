import { useEffect, useState } from 'react'
import type { useLabelDiscogs } from './useLabelDiscogs'

// Discogs allows 60 requests a minute, shared with covers and imports.
export const maxPagesPerSearch = 10

type Goal = { rows: number; fromPage: number }

// Discogs cannot filter a label by catalog number or by match status, so the
// next pages are requested until the filters have something to show.
export function useCatalogAutoLoad(
  catalog: Pick<
    ReturnType<typeof useLabelDiscogs>,
    'page' | 'pending' | 'error' | 'cancelled' | 'loadMore'
  >,
  visibleCount: number,
  enabled: boolean,
) {
  const [requested, setRequested] = useState<Goal | null>(null)
  // Once met, a request must not come back when a settled row leaves the list.
  if (requested && visibleCount >= requested.rows) setRequested(null)
  const { page, pending, error, cancelled, loadMore } = catalog
  const goal = requested ?? { rows: enabled ? 1 : 0, fromPage: 1 }
  const wanted =
    page !== null &&
    page.page < page.pages &&
    page.page - goal.fromPage < maxPagesPerSearch &&
    visibleCount < goal.rows
  const shouldLoad = wanted && !pending && !error && !cancelled

  // Runs after every render; the catalog ignores a request while one is active.
  useEffect(() => {
    if (shouldLoad) void loadMore(true)
  })

  return {
    searching: wanted && pending,
    // Filters changed, so an earlier request for more rows no longer applies.
    reset: () => setRequested(null),
    loadMore: () => {
      setRequested({ rows: visibleCount + 1, fromPage: page?.page ?? 1 })
      void loadMore()
    },
  }
}
