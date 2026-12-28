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
  select: (releaseId: string | null) => void
}>

/** Wanted releases these files may belong to, and the one that receives them. */
export function useImportWantedMatches(
  sessionId: string | undefined,
  draft: ReleaseImportDraft,
): ImportWantedMatches {
  const [matches, setMatches] = useState<ImportWantedMatch[]>([])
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
            if (isCurrent) setMatches(found)
          },
          () => {
            // The offer is optional, so the draft can still become a new release.
            if (isCurrent) setMatches([])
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

  const available = isEnabled ? matches : []
  return {
    matches: available,
    selectedId: selectedMatch(available, choice),
    select: setChoice,
  }
}

/** Files are a digital copy, so only a wanted digital copy is chosen in advance. */
function selectedMatch(
  matches: ImportWantedMatch[],
  choice: string | null | undefined,
) {
  if (choice === null || matches.some((match) => match.releaseId === choice)) {
    return choice ?? null
  }
  return matches[0]?.wantedMediums.includes('digital')
    ? matches[0].releaseId
    : null
}
