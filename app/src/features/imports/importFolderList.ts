import type {
  ReleaseImportScanDiagnosticSummary,
  ReleaseImportSession,
} from '../catalog/catalogApi'
import type { FolderWatchState, WatchedFolderState } from './folderWatchStore'

/** One row of the import folders list: an import session, a watched folder, or both. */
export type ImportFolderEntry = Readonly<{
  key: string
  session: ReleaseImportSession | null
  watched: WatchedFolderState | null
  path: string | null
}>

export type ImportFolderGroups = Readonly<{
  /** Rows that need the user: releases or loose files to review, disk changes, failed checks, or the selected row. */
  active: ImportFolderEntry[]
  /** Rows with nothing left to do, shown folded. */
  settled: ImportFolderEntry[]
}>

/**
 * Joins import sessions with watched folders so each folder appears once.
 * Watched folders without a listed session still get a row, so a folder that
 * was never imported or whose import is hidden can be checked or unwatched.
 */
export function importFolderEntries(
  sessions: ReleaseImportSession[],
  watch: FolderWatchState,
  includeWatchOnly: boolean,
): ImportFolderEntry[] {
  const folders = Object.values(watch)
  const watchBySession = new Map<string, WatchedFolderState>()
  for (const folder of folders) {
    // A folder can have several retained scans; only its receiving import,
    // or else the first listed import of the same path, carries the watch.
    const target =
      sessions.find((session) => session.id === folder.sessionId) ??
      sessions.find(
        (session) =>
          session.sourceRoot === folder.sourceRoot &&
          !watchBySession.has(session.id),
      )
    if (target) {
      watchBySession.set(target.id, folder)
    }
  }
  const claimed = new Set(
    [...watchBySession.values()].map((folder) => folder.sourceRoot),
  )
  const entries: ImportFolderEntry[] = sessions.map((session) => ({
    key: session.id,
    session,
    watched: watchBySession.get(session.id) ?? null,
    path: session.sourceRoot,
  }))

  if (!includeWatchOnly) {
    return entries
  }

  for (const folder of folders) {
    if (!claimed.has(folder.sourceRoot)) {
      entries.push({
        key: `watch:${folder.sourceRoot}`,
        session: null,
        watched: folder,
        path: folder.sourceRoot,
      })
    }
  }
  return entries
}

export function entryHasWorkToReview(entry: ImportFolderEntry) {
  const { session, watched } = entry
  if (
    watched &&
    (watched.newDraftIds.length > 0 ||
      watched.changes.length > 0 ||
      watched.status === 'error')
  ) {
    return true
  }

  if (!session || session.archivedAt) {
    return false
  }

  // A session completes when its last draft is decided, even while loose
  // files remain, so loose files keep a folder on top on their own.
  return (
    session.looseFileCandidateCount > 0 ||
    (session.status === 'readyForReview' && session.draftCount > 0)
  )
}

/** Splits rows into those that need the user and those with nothing left to do. */
export function groupImportFolders(
  entries: ImportFolderEntry[],
  selectedSessionId: string,
): ImportFolderGroups {
  const active: ImportFolderEntry[] = []
  const settled: ImportFolderEntry[] = []
  for (const entry of entries) {
    const isSelected =
      Boolean(selectedSessionId) && entry.session?.id === selectedSessionId
    if (isSelected || entryHasWorkToReview(entry)) {
      active.push(entry)
    } else {
      settled.push(entry)
    }
  }
  return { active, settled }
}

/** Splits a folder path into its last segment and the parent path before it. */
export function folderNameParts(path: string | null) {
  if (!path) {
    return { name: 'External metadata import', parent: '', shortParent: '' }
  }

  let end = path.length
  while (end > 1 && path[end - 1] === '/') {
    end -= 1
  }
  const trimmed = path.slice(0, end)
  const index = trimmed.lastIndexOf('/')
  if (index <= 0) {
    return { name: trimmed || path, parent: '', shortParent: '' }
  }

  const parent = trimmed.slice(0, index)
  const parentSegments = parent.split('/').filter(Boolean)
  return {
    name: trimmed.slice(index + 1),
    parent,
    shortParent:
      parentSegments.length > 2
        ? `…/${parentSegments.slice(-2).join('/')}`
        : parent,
  }
}

export function isWatchAction(pendingAction: string | null) {
  return pendingAction?.startsWith('watch-') ?? false
}

export function watchStatusText(folder: WatchedFolderState) {
  if (folder.status === 'checking') {
    return 'Checking…'
  }

  if (folder.status === 'error') {
    return `Check failed: ${folder.error ?? 'folder is unavailable'}`
  }

  return folder.lastCheckedAt
    ? `Checked ${new Date(folder.lastCheckedAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}`
    : 'Not checked yet'
}

export function diagnosticSeverityCounts(
  summaries: ReleaseImportScanDiagnosticSummary[] | null | undefined,
) {
  return {
    error: diagnosticSeverityCount(summaries, 'error'),
    warning: diagnosticSeverityCount(summaries, 'warning'),
  }
}

function diagnosticSeverityCount(
  summaries: ReleaseImportScanDiagnosticSummary[] | null | undefined,
  severity: 'warning' | 'error',
) {
  return (summaries ?? [])
    .filter((summary) => summary.severity === severity)
    .reduce((total, summary) => total + summary.count, 0)
}
