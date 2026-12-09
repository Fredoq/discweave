import type {
  ImportLooseFileTrashPlan,
  ImportReleaseTrashRequest,
  ImportReleaseTrashResult,
} from '../../desktop'
import type { ReleaseImportLooseFileCandidate } from '../catalog/catalogApi'

export type LooseFileFolderPlan = ImportLooseFileTrashPlan['groups'][number]

export type LooseFileTrashGroup = Readonly<{
  folderPath: string
  candidates: ReleaseImportLooseFileCandidate[]
  plan: LooseFileFolderPlan
  /** Pending loose files in the same folder that are not selected. */
  unselectedSiblingIds: string[]
}>

/** One desktop plan covers every folder of the selection. */
export type LooseFileTrashSelection = Readonly<{
  planId: string
  groups: LooseFileTrashGroup[]
}>

export type LooseFileTrashOutcome = Readonly<{
  trashedCandidateIds: string[]
  failureMessage: string | null
}>

function importsBridge() {
  return globalThis.window?.discweaveDesktop?.imports
}

export function isLooseFileTrashAvailable() {
  const bridge = importsBridge()
  return Boolean(bridge?.planLooseFileTrash && bridge.trashLooseFiles)
}

export function looseFileFolder(filePath: string) {
  const separatorIndex = Math.max(
    filePath.lastIndexOf('/'),
    filePath.lastIndexOf('\\'),
  )
  return separatorIndex > 0 ? filePath.slice(0, separatorIndex) : filePath
}

// Each folder is planned on its own, so a folder goes to Trash whole only
// when every audio file in it is selected.
export async function planLooseFileTrash(
  selected: ReleaseImportLooseFileCandidate[],
  allCandidates: ReleaseImportLooseFileCandidate[],
): Promise<LooseFileTrashSelection> {
  const planTrash = importsBridge()?.planLooseFileTrash
  if (!planTrash) {
    throw new Error(
      'Moving files to Trash is available only in the desktop app.',
    )
  }

  const selectedIds = new Set(selected.map((candidate) => candidate.id))
  const folders = [
    ...groupByFolder(
      selected.filter((candidate) => candidate.filePath.trim()),
    ).entries(),
  ]
  const plan = await planTrash({ groups: folders.map(folderRequest) })
  if (plan.groups.length !== folders.length) {
    throw new Error('The desktop app returned an incomplete Trash plan.')
  }

  return {
    planId: plan.planId,
    groups: folders.map(([folderPath, candidates], index) => ({
      folderPath,
      candidates,
      plan: plan.groups[index],
      unselectedSiblingIds: allCandidates
        .filter(
          (candidate) =>
            candidate.decision === 'pending' &&
            !selectedIds.has(candidate.id) &&
            looseFileFolder(candidate.filePath) === folderPath,
        )
        .map((candidate) => candidate.id),
    })),
  }
}

export async function trashLooseFileSelection(
  selection: LooseFileTrashSelection,
): Promise<LooseFileTrashOutcome> {
  const trash = importsBridge()?.trashLooseFiles
  if (!trash) {
    throw new Error(
      'Moving files to Trash is available only in the desktop app.',
    )
  }

  try {
    const result = await trash({
      groups: selection.groups.map((group) =>
        folderRequest([group.folderPath, group.candidates]),
      ),
      planId: selection.planId,
    })
    return {
      trashedCandidateIds: selection.groups.flatMap((group, index) => {
        const groupResult = result.groups.at(index)
        return groupResult ? movedCandidateIds(group, groupResult) : []
      }),
      failureMessage: result.ok
        ? null
        : (result.message ?? 'The system could not move a file.'),
    }
  } catch (error) {
    return { trashedCandidateIds: [], failureMessage: errorMessage(error) }
  }
}

function folderRequest([folderPath, candidates]: readonly [
  string,
  ReleaseImportLooseFileCandidate[],
]): ImportReleaseTrashRequest {
  return {
    sourcePath: folderPath,
    filePaths: candidates.map((candidate) => candidate.filePath),
  }
}

// Files that were already missing never reach the Trash, so they stay
// pending; in folder mode the folder carries every planned audio file.
function movedCandidateIds(
  group: LooseFileTrashGroup,
  result: ImportReleaseTrashResult,
) {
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
