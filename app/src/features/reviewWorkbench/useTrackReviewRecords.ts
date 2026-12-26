import { useEffect, useState } from 'react'
import type { TrackDto } from '../catalog/api/catalogTypes'
import { loadDuplicateTrackRecords } from './duplicateTrackReview'

export function useTrackReviewRecords(ids: readonly string[]) {
  const [records, setRecords] = useState<TrackDto[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    void loadDuplicateTrackRecords(ids)
      .then((loaded) => {
        if (current) setRecords(loaded)
      })
      .catch((reason: unknown) => {
        if (current)
          setError(
            reason instanceof Error && reason.message.startsWith('A candidate')
              ? reason.message
              : 'Candidate records could not be loaded. Try again.',
          )
      })
    return () => {
      current = false
    }
  }, [ids, attempt])

  return {
    records,
    setRecords,
    error,
    retry: () => {
      setError(null)
      setAttempt((value) => value + 1)
    },
  }
}
