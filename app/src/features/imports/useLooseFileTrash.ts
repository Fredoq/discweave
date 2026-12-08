import { useCallback, useState } from 'react'
import type { ReleaseImportLooseFileCandidate } from '../catalog/catalogApi'
import {
  isLooseFileTrashAvailable,
  planLooseFileTrash,
  trashLooseFileGroups,
  type LooseFileTrashGroup,
} from './looseFileTrash'

export type LooseFileTrashState =
  | { status: 'closed' }
  | { status: 'planning' }
  | { status: 'ready'; groups: LooseFileTrashGroup[] }
  | { status: 'trashing'; groups: LooseFileTrashGroup[] }
  | { status: 'failed'; groups: LooseFileTrashGroup[]; message: string }

export type LooseFileTrash = Readonly<{
  isAvailable: boolean
  state: LooseFileTrashState
  open: (candidateIds: string[]) => Promise<void>
  selectFolder: (group: LooseFileTrashGroup) => Promise<void>
  cancel: () => void
  confirm: () => Promise<void>
}>

export function useLooseFileTrash(
  candidates: ReleaseImportLooseFileCandidate[],
  onTrashed: (candidateIds: string[]) => Promise<void>,
): LooseFileTrash {
  const [state, setState] = useState<LooseFileTrashState>({
    status: 'closed',
  })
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

      setState({ status: 'planning' })
      try {
        setState({
          status: 'ready',
          groups: await planLooseFileTrash(selected, candidates),
        })
      } catch (error) {
        setState({
          status: 'failed',
          groups: [],
          message:
            error instanceof Error && error.message
              ? error.message
              : 'Could not inspect the loose files.',
        })
      }
    },
    [candidates],
  )

  const selectFolder = useCallback(
    async (group: LooseFileTrashGroup) => {
      if (state.status !== 'ready') {
        return
      }

      await open([
        ...state.groups.flatMap((item) =>
          item.candidates.map((candidate) => candidate.id),
        ),
        ...group.unselectedSiblingIds,
      ])
    },
    [open, state],
  )

  const cancel = useCallback(() => {
    setState({ status: 'closed' })
  }, [])

  const confirm = useCallback(async () => {
    if (state.status !== 'ready') {
      return
    }

    const { groups } = state
    setState({ status: 'trashing', groups })
    const outcome = await trashLooseFileGroups(groups)
    if (outcome.trashedCandidateIds.length > 0) {
      await onTrashed(outcome.trashedCandidateIds)
    }

    if (outcome.failureMessage) {
      setState({
        status: 'failed',
        groups,
        message: failureMessage(
          outcome.trashedCandidateIds.length,
          outcome.failureMessage,
        ),
      })
      return
    }

    setState({ status: 'closed' })
  }, [onTrashed, state])

  return { isAvailable, state, open, selectFolder, cancel, confirm }
}

function failureMessage(movedCount: number, message: string) {
  if (movedCount === 0) {
    return message
  }

  const moved =
    movedCount === 1 ? '1 loose file was' : `${movedCount} loose files were`
  return `${message} ${moved} already moved to Trash.`
}
