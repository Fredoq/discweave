import { useCallback, useEffect, useRef, useState } from 'react'
import { followedLabelsApi } from './followedLabelsApi'

/** Followed label ids, or null until they are known. */
export function useFollowedLabels() {
  const [followedIds, setFollowedIds] = useState<ReadonlySet<string> | null>(
    null,
  )
  const [error, setError] = useState('')
  const pendingIds = useRef(new Set<string>())

  const load = useCallback(async () => {
    try {
      const labelIds = await followedLabelsApi.load()
      setFollowedIds(new Set(labelIds))
      setError('')
    } catch {
      setError('Followed labels could not be loaded.')
    }
  }, [])

  useEffect(() => {
    // The state changes only after the request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function toggleFollowed(labelId: string) {
    if (!followedIds || pendingIds.current.has(labelId)) return
    const isFollowed = !followedIds.has(labelId)
    pendingIds.current.add(labelId)
    setError('')
    setFollowedIds((ids) => withFollowed(ids, labelId, isFollowed))
    try {
      await followedLabelsApi.setFollowed(labelId, isFollowed)
    } catch {
      setFollowedIds((ids) => withFollowed(ids, labelId, !isFollowed))
      setError('The change was not saved. Try again.')
    } finally {
      pendingIds.current.delete(labelId)
    }
  }

  return { error, followedIds, reload: load, toggleFollowed }
}

function withFollowed(
  ids: ReadonlySet<string> | null,
  labelId: string,
  isFollowed: boolean,
) {
  const next = new Set(ids)
  if (isFollowed) next.add(labelId)
  else next.delete(labelId)
  return next
}
