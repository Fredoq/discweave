import { useCallback, useRef, useState } from 'react'
import type { ReleaseImportLooseFileCandidate } from '../catalog/catalogApi'
import {
  isLooseFileTrashAvailable,
  planLooseFileTrash,
  trashLooseFileSelection,
  type LooseFileTrashGroup,
  type LooseFileTrashSelection,
} from './looseFileTrash'

/** Files already in the Trash whose new state is not saved yet. */
export type UnrecordedLooseFileTrash = Readonly<{
  sessionId: string
  candidateIds: string[]
}>

/** A desktop plan bound to the import session it was made in. */
export type PlannedLooseFileTrash = LooseFileTrashSelection &
  Readonly<{ sessionId: string }>

export type LooseFileTrashState =
  | { status: 'closed' }
  | { status: 'planning' }
  | { status: 'ready'; selection: PlannedLooseFileTrash }
  | { status: 'trashing'; selection: PlannedLooseFileTrash }
  | {
      status: 'failed'
      selection: PlannedLooseFileTrash | null
      message: string
      unrecorded?: UnrecordedLooseFileTrash
      isSaving?: boolean
    }

export type LooseFileTrash = Readonly<{
  isAvailable: boolean
  state: LooseFileTrashState
  open: (candidateIds: string[]) => Promise<void>
  selectFolder: (group: LooseFileTrashGroup) => Promise<void>
  cancel: () => void
  confirm: () => Promise<void>
  retryRecord: () => Promise<void>
}>

/**
 * @param onTrashed records moved files; resolves false when the record
 * request failed and nothing was saved.
 */
export function useLooseFileTrash(
  sessionId: string,
  candidates: ReleaseImportLooseFileCandidate[],
  onTrashed: (sessionId: string, candidateIds: string[]) => Promise<boolean>,
): LooseFileTrash {
  const [state, setState] = useState<LooseFileTrashState>({
    status: 'closed',
  })
  const inspection = useRef(0)
  const isAvailable = isLooseFileTrashAvailable()

  const open = useCallback(
    async (candidateIds: string[]) => {
      const ids = new Set(candidateIds)
      const selected = candidates.filter(
        (candidate) =>
          ids.has(candidate.id) && candidate.decision === 'pending',
      )
      if (selected.length === 0) {
        return
      }

      const token = ++inspection.current
      setState({ status: 'planning' })
      try {
        const selection = await planLooseFileTrash(selected, candidates)
        if (token !== inspection.current) return
        setState({
          status: 'ready',
          selection: { ...selection, sessionId },
        })
      } catch (error) {
        if (token !== inspection.current) return
        setState({
          status: 'failed',
          selection: null,
          message:
            error instanceof Error && error.message
              ? error.message
              : 'Could not inspect the loose files.',
        })
      }
    },
    [candidates, sessionId],
  )

  const selectFolder = useCallback(
    async (group: LooseFileTrashGroup) => {
      if (state.status !== 'ready') {
        return
      }

      await open([
        ...state.selection.groups.flatMap((item) =>
          item.candidates.map((candidate) => candidate.id),
        ),
        ...group.unselectedSiblingIds,
      ])
    },
    [open, state],
  )

  const cancel = useCallback(() => {
    inspection.current += 1
    setState({ status: 'closed' })
  }, [])

  const record = useCallback(
    async (
      selection: PlannedLooseFileTrash | null,
      unrecorded: UnrecordedLooseFileTrash,
      moveFailure: string | null,
    ) => {
      const recorded = await onTrashed(
        unrecorded.sessionId,
        unrecorded.candidateIds,
      )
      if (!recorded) {
        setState({
          status: 'failed',
          selection,
          unrecorded,
          message: `${formatMoved(unrecorded.candidateIds.length)} moved to Trash, but saving that failed. Retry saving; nothing will be moved again.`,
        })
        return
      }

      setState(
        moveFailure
          ? {
              status: 'failed',
              selection,
              message: `${moveFailure} ${formatMoved(unrecorded.candidateIds.length)} already moved to Trash.`,
            }
          : { status: 'closed' },
      )
    },
    [onTrashed],
  )

  const confirm = useCallback(async () => {
    if (state.status !== 'ready') {
      return
    }

    const { selection } = state
    setState({ status: 'trashing', selection })
    const outcome = await trashLooseFileSelection(selection)
    if (outcome.trashedCandidateIds.length === 0) {
      setState(
        outcome.failureMessage
          ? { status: 'failed', selection, message: outcome.failureMessage }
          : { status: 'closed' },
      )
      return
    }

    await record(
      selection,
      {
        sessionId: selection.sessionId,
        candidateIds: outcome.trashedCandidateIds,
      },
      outcome.failureMessage,
    )
  }, [record, state])

  const retryRecord = useCallback(async () => {
    if (state.status !== 'failed' || !state.unrecorded) {
      return
    }

    const { selection, unrecorded } = state
    setState({ ...state, isSaving: true })
    await record(selection, unrecorded, null)
  }, [record, state])

  return {
    isAvailable,
    state,
    open,
    selectFolder,
    cancel,
    confirm,
    retryRecord,
  }
}

function formatMoved(count: number) {
  return count === 1 ? '1 loose file was' : `${count} loose files were`
}
