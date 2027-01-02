import { useEffect, useRef, useState } from 'react'
import {
  findImportWantedMatches,
  type ImportWantedMatch,
  type ReleaseImportDraft,
} from '../catalog/catalogApi'
import { skipServerImportRequests } from './importHelpers'

const editDelayMs = 400

export type ImportWantedMatches = Readonly<{
  matches: ImportWantedMatch[]
  selectedId: string | null
  /** The matches belong to an earlier state of the draft until the new ones load. */
  isRefreshing: boolean
  select: (releaseId: string | null) => void
}>

/**
 * Releases in Wanted or in the collection that these files may belong to, and
 * the one that receives them.
 */
export function useImportWantedMatches(
  sessionId: string | undefined,
  draft: ReleaseImportDraft,
): ImportWantedMatches {
  const [loaded, setLoaded] = useState<{
    key: string | null
    matches: ImportWantedMatch[]
  }>({ key: null, matches: [] })
  // Undefined until the collector chooses; null means a separate release.
  const [choice, setChoice] = useState<string | null>()
  const isEnabled =
    Boolean(sessionId) &&
    draft.sourceKind === 'localFiles' &&
    draft.status !== 'confirmed' &&
    draft.status !== 'skipped' &&
    !skipServerImportRequests()
  const matchKey = JSON.stringify([
    draft.title,
    draft.artistCredits ?? draft.artistNames,
    draft.externalSources,
    draft.tracks.map((track) => [
      track.title,
      track.position,
      track.isSkipped,
      track.selectedTrackId,
    ]),
  ])
  const latestDraft = useRef(draft)
  const hasLoaded = useRef(false)
  useEffect(() => {
    latestDraft.current = draft
  }, [draft])

  useEffect(() => {
    if (!isEnabled || !sessionId) return
    let isCurrent = true
    const timer = window.setTimeout(
      () => {
        hasLoaded.current = true
        findImportWantedMatches(sessionId, latestDraft.current).then(
          (found) => {
            if (isCurrent) setLoaded({ key: matchKey, matches: found })
          },
          () => {
            // The offer is optional, so the draft can still become a new release.
            if (isCurrent) setLoaded({ key: matchKey, matches: [] })
          },
        )
      },
      hasLoaded.current ? editDelayMs : 0,
    )
    return () => {
      isCurrent = false
      window.clearTimeout(timer)
    }
  }, [isEnabled, matchKey, sessionId])

  const available = isEnabled ? loaded.matches : []
  return {
    matches: available,
    selectedId: selectedMatch(available, choice, hasDiscogsSource(draft)),
    isRefreshing: isEnabled && loaded.key !== matchKey,
    select: setChoice,
  }
}

/**
 * Files are a digital copy, so only a wanted digital copy or a release that
 * surely has a place for them is chosen in advance.
 */
function selectedMatch(
  matches: ImportWantedMatch[],
  choice: string | null | undefined,
  hasDiscogsRelease: boolean,
) {
  if (choice === null || matches.some((match) => match.releaseId === choice)) {
    return choice ?? null
  }
  const first = matches[0]
  if (!first) return null
  const isLikely =
    first.wantedMediums.length > 0
      ? first.wantedMediums.includes('digital')
      : first.isSameDiscogsRelease ||
        // Another Discogs release of the same title is another edition.
        (Boolean(first.hasDigitalCopy) && !hasDiscogsRelease)
  return isLikely ? first.releaseId : null
}

function hasDiscogsSource(draft: ReleaseImportDraft) {
  return Boolean(
    draft.externalSources?.some(
      ({ providerCode, resourceType }) =>
        providerCode === 'discogs' && resourceType === 'release',
    ),
  )
}
