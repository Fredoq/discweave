import { useEffect, useState } from 'react'
import { searchImportTrackCandidates } from '../catalog/catalogApi'
import type { TrackMatch } from '../catalog/catalogApi'

const searchDelayMs = 180
const minimumQueryLength = 2

type SearchState = { query: string; items: TrackMatch[]; message: string }

const emptySearch: SearchState = { query: '', items: [], message: '' }

export function useImportTrackCandidates(query: string) {
  const [state, setState] = useState(emptySearch)
  const normalizedQuery = query.trim()

  useEffect(() => {
    if (normalizedQuery.length < minimumQueryLength) {
      return
    }

    let isCurrent = true
    const timeout = globalThis.setTimeout(() => {
      searchImportTrackCandidates(normalizedQuery).then(
        (response) => {
          if (isCurrent) {
            setState({
              query: normalizedQuery,
              items: response?.items ?? [],
              message: 'No matching tracks in the collection.',
            })
          }
        },
        () => {
          if (isCurrent) {
            setState({
              query: normalizedQuery,
              items: [],
              message: 'Could not search the collection. Try again.',
            })
          }
        },
      )
    }, searchDelayMs)

    return () => {
      isCurrent = false
      globalThis.clearTimeout(timeout)
    }
  }, [normalizedQuery])

  return state.query === normalizedQuery ? state : emptySearch
}
