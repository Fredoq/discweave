import type { ReleaseImportLooseFileCandidate } from '../catalog/catalogApi'
import type {
  ImportReleaseTrashPlan,
  ImportReleaseTrashResult,
} from './importFileActions'

export type LooseFileTrashGroup = Readonly<{
  folderPath: string
  candidates: ReleaseImportLooseFileCandidate[]
  plan: ImportReleaseTrashPlan
  /** Pending loose files in the same folder that are not selected. */
  unselectedSiblingIds: string[]
}>

export type LooseFileTrashOutcome = Readonly<{
  trashedCandidateIds: string[]
  failureMessage: string | null
}>

// The desktop shell keeps at most 64 pending Trash plans, so one request must
// not plan more folders than that or the oldest plans expire before confirm.
export const maxLooseFileTrashFolders = 64

function importsBridge() {
  return globalThis.window?.discweaveDesktop?.imports
}

export function isLooseFileTrashAvailable() {
  const bridge = importsBridge()
  return Boolean(bridge?.planReleaseTrash && bridge.trashRelease)
}

export function looseFileFolder(filePath: string) {
  const separatorIndex = Math.max(
    filePath.lastIndexOf('/'),
    filePath.lastIndexOf('\\'),
  )
  return separatorIndex > 0 ? filePath.slice(0, separatorIndex) : filePath
}

// Each folder gets its own plan, so a folder goes to Trash whole only when
// every audio file in it is selected.
export async function planLooseFileTrash(
  selected: ReleaseImportLooseFileCandidate[],
  allCandidates: ReleaseImportLooseFileCandidate[],
): Promise<LooseFileTrashGroup[]> {
  const plan = importsBridge()?.planReleaseTrash
  if (!plan) {
    throw new Error(
      'Moving files to Trash is available only in the desktop app.',
    )
  }

  const selectedIds = new Set(selected.map((candidate) => candidate.id))
  const groups = groupByFolder(
    selected.filter((candidate) => candidate.filePath.trim()),
  )
  if (groups.size > maxLooseFileTrashFolders) {
    throw new Error(
      `Select files from at most ${maxLooseFileTrashFolders} folders at a time. This selection spans ${groups.size} folders.`,
    )
  }
  return await Promise.all(
    [...groups.entries()].map(async ([folderPath, candidates]) => ({
      folderPath,
      candidates,
      plan: await plan({
        sourcePath: folderPath,
        filePaths: candidates.map((candidate) => candidate.filePath),
      }),
      unselectedSiblingIds: allCandidates
        .filter(
          (candidate) =>
            candidate.decision === 'pending' &&
            !selectedIds.has(candidate.id) &&
            looseFileFolder(candidate.filePath) === folderPath,
        )
        .map((candidate) => candidate.id),
    })),
  )
}

export async function trashLooseFileGroups(
  groups: LooseFileTrashGroup[],
): Promise<LooseFileTrashOutcome> {
  const trash = importsBridge()?.trashRelease
  if (!trash) {
    throw new Error(
      'Moving files to Trash is available only in the desktop app.',
    )
  }

  const trashedCandidateIds: string[] = []
  for (const group of groups) {
    let result: ImportReleaseTrashResult
    try {
      result = await trash({
        sourcePath: group.folderPath,
        filePaths: group.candidates.map((candidate) => candidate.filePath),
        planId: group.plan.planId,
      })
    } catch (error) {
      return {
        trashedCandidateIds,
        failureMessage: errorMessage(error),
      }
    }

    trashedCandidateIds.push(...trashedIds(group, result))
    if (!result.ok) {
      return {
        trashedCandidateIds,
        failureMessage: result.message ?? 'The system could not move a file.',
      }
    }
  }

  return { trashedCandidateIds, failureMessage: null }
}

function trashedIds(
  group: LooseFileTrashGroup,
  result: ImportReleaseTrashResult,
) {
  // Files that were already missing never reach the Trash, so they stay
  // pending; in folder mode the folder carries every planned audio file.
  const movedPaths = new Set(
    result.ok
      ? group.plan.audioFiles
      : result.trashedPaths.filter((trashedPath) =>
          group.plan.audioFiles.includes(trashedPath),
        ),
  )
  return group.candidates
    .filter((candidate) => movedPaths.has(candidate.filePath))
    .map((candidate) => candidate.id)
}

function groupByFolder(candidates: ReleaseImportLooseFileCandidate[]) {
  const groups = new Map<string, ReleaseImportLooseFileCandidate[]>()
  for (const candidate of candidates) {
    const folderPath = looseFileFolder(candidate.filePath)
    groups.set(folderPath, [...(groups.get(folderPath) ?? []), candidate])
  }

  return new Map(
    [...groups.entries()].sort(([left], [right]) => left.localeCompare(right)),
  )
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message
    ? error.message
    : 'Could not move the loose files to Trash.'
}
