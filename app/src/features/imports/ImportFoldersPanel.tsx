import { ChevronRight, Eye, MoreHorizontal } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { DateAddedSortSelect } from '../catalog/DateAddedSortSelect'
import { useDateAddedSort } from '../catalog/dateAddedSort'
import type {
  DesktopImportScanMode,
  ImportSessionFilter,
  ReleaseImportSession,
} from '../catalog/catalogApi'
import { CatalogChanges, type ChangeActions } from './ImportFolderWatchPanels'
import {
  draftMatchesStatusFilter,
  type DraftStatusFilter,
} from './importDraftStatusFilter'
import type { FolderWatchState, WatchedFolderState } from './folderWatchStore'
import {
  diagnosticSeverityCounts,
  entryHasWorkToReview,
  isWatchAction,
  watchStatusText,
  folderNameParts,
  groupImportFolders,
  importFolderEntries,
  type ImportFolderEntry,
} from './importFolderList'

const sessionFilterOptions: Array<{
  value: ImportSessionFilter
  label: string
}> = [
  { value: 'all', label: 'All active' },
  { value: 'ready', label: 'Needs review' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'hasLooseFiles', label: 'Has loose files' },
  { value: 'hasWarningsOrErrors', label: 'Warnings/errors' },
  { value: 'missingHashes', label: 'Missing hashes' },
  { value: 'duplicateMatches', label: 'Duplicate matches' },
]

export type ImportFolderActions = ChangeActions &
  Readonly<{
    onArchive: (session: ReleaseImportSession) => void
    onCheckNow: (sourceRoot: string) => void
    onDelete: (session: ReleaseImportSession) => void
    onRescan?: (
      session: ReleaseImportSession,
      mode: DesktopImportScanMode,
    ) => void
    onSelect: (sessionId: string) => void
    onStopWatching: (sourceRoot: string) => void
    onWatchSession?: (session: ReleaseImportSession) => void
  }>

type ImportFolderMenuProps = ImportFolderActions &
  Readonly<{
    isDesktop?: boolean
    pendingAction?: string | null
  }>

type ImportFoldersPanelProps = ImportFolderActions &
  Readonly<{
    includeArchived: boolean
    isDesktop?: boolean
    pendingAction?: string | null
    selectedSession: ReleaseImportSession | null
    sessionFilter: ImportSessionFilter
    sessions: ReleaseImportSession[]
    watch?: FolderWatchState
    onFilterChange: (filter: ImportSessionFilter) => void
    onIncludeArchivedChange: (includeArchived: boolean) => void
  }>

/**
 * Import sessions and watched folders as one list. Folders that need review
 * stay on top; folders with nothing left to do fold into one row.
 */
export function ImportFoldersPanel(props: ImportFoldersPanelProps) {
  const {
    includeArchived,
    selectedSession,
    sessionFilter,
    sessions,
    watch = {},
    onFilterChange,
    onIncludeArchivedChange,
  } = props
  const {
    sort,
    setSort,
    sortedRecords: sortedSessions,
  } = useDateAddedSort(sessions, 'imports')
  const entries = importFolderEntries(
    sortedSessions,
    watch,
    sessionFilter === 'all',
  )
  const selectedSessionId = selectedSession?.id ?? ''
  const { active, settled } = groupImportFolders(entries, selectedSessionId)
  const toReviewCount = entries.filter(entryHasWorkToReview).length

  return (
    <section className="panel catalog-panel imports-folders-panel">
      <div className="panel-heading imports-sessions-heading">
        <div>
          <h2>Import folders</h2>
          <p>
            {entries.length} {entries.length === 1 ? 'folder' : 'folders'}
            {toReviewCount > 0 ? ` · ${toReviewCount} to review` : ''}
          </p>
        </div>
        <div className="imports-session-filters" aria-label="Session filters">
          <DateAddedSortSelect value={sort} onChange={setSort} />
          <label>
            <span>Filter</span>
            <select
              value={sessionFilter}
              onChange={(event) => {
                onFilterChange(event.currentTarget.value as ImportSessionFilter)
              }}
            >
              {sessionFilterOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="imports-session-archive-toggle">
            <input
              checked={includeArchived}
              type="checkbox"
              onChange={(event) => {
                onIncludeArchivedChange(event.currentTarget.checked)
              }}
            />
            <span>Show archived</span>
          </label>
        </div>
      </div>
      {entries.length === 0 ? (
        <p className="imports-status imports-folders-empty">
          No imports yet. Scan or watch a folder to start.
        </p>
      ) : null}
      {active.length > 0 ? (
        <ul className="imports-folder-list">
          {active.map((entry) => (
            <ImportFolderRow key={entry.key} entry={entry} {...props} />
          ))}
        </ul>
      ) : null}
      {settled.length > 0 ? (
        <details
          className="imports-folder-settled"
          open={active.length === 0 ? true : undefined}
        >
          <summary>
            <ChevronRight
              size={14}
              aria-hidden="true"
              className="imports-folder-chevron"
            />
            <span>Nothing to review</span>
            <span className="imports-folder-settled-count">
              {settled.length} {settled.length === 1 ? 'folder' : 'folders'}
            </span>
          </summary>
          <ul className="imports-folder-list">
            {settled.map((entry) => (
              <ImportFolderRow key={entry.key} entry={entry} {...props} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  )
}

function ImportFolderRow({
  entry,
  selectedSession,
  ...props
}: ImportFoldersPanelProps & Readonly<{ entry: ImportFolderEntry }>) {
  const { session, watched } = entry
  const isSelected = Boolean(session) && session?.id === selectedSession?.id
  const { name, shortParent } = folderNameParts(entry.path)
  const selectId = session?.id ?? watched?.sessionId ?? null
  const fullName = entry.path ?? name

  return (
    <li className={isSelected ? 'is-selected' : undefined}>
      <div className="imports-folder-row">
        <button
          aria-current={isSelected ? 'true' : undefined}
          aria-label={fullName}
          className="imports-row-select-button imports-folder-name"
          disabled={!selectId}
          title={fullName}
          type="button"
          onClick={() => {
            if (selectId) {
              props.onSelect(selectId)
            }
          }}
        >
          <strong>{name}</strong>
          {shortParent ? <span>{shortParent}</span> : null}
        </button>
        <FolderBadges
          entry={entry}
          selectedSession={isSelected ? selectedSession : null}
        />
        <FolderActionsMenu entry={entry} folderName={name} {...props} />
      </div>
      {isSelected && session ? (
        <SelectedFolderDetails session={session} watched={watched} {...props} />
      ) : null}
      {!session && watched ? (
        <WatchOnlyDetails watched={watched} {...props} />
      ) : null}
    </li>
  )
}

function FolderActionsMenu({
  entry,
  folderName,
  ...props
}: ImportFolderMenuProps &
  Readonly<{ entry: ImportFolderEntry; folderName: string }>) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!isOpen) {
      return undefined
    }

    function closeOnOutsidePointer(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [isOpen])

  return (
    <div className="imports-folder-menu" ref={containerRef}>
      <button
        aria-controls={isOpen ? menuId : undefined}
        aria-expanded={isOpen}
        aria-label={`Actions for ${folderName}`}
        className="button button-secondary button-compact imports-folder-menu-button"
        title="Folder actions"
        type="button"
        onClick={() => setIsOpen((current) => !current)}
      >
        <MoreHorizontal size={15} aria-hidden="true" />
      </button>
      {isOpen ? (
        <div className="imports-folder-menu-popover" id={menuId}>
          <FolderActions
            entry={entry}
            {...props}
            onDone={() => setIsOpen(false)}
          />
        </div>
      ) : null}
    </div>
  )
}

function FolderActions({
  entry,
  isDesktop = false,
  pendingAction = null,
  onArchive,
  onCheckNow,
  onDelete,
  onDone,
  onRescan,
  onStopWatching,
  onWatchSession,
}: ImportFolderMenuProps &
  Readonly<{ entry: ImportFolderEntry; onDone: () => void }>) {
  const { session, watched } = entry
  const isWatchBusy = isWatchAction(pendingAction)
  const canWatch =
    isDesktop &&
    onWatchSession &&
    session?.sourceKind === 'localFiles' &&
    !session.archivedAt &&
    !watched
  const run = (action: () => void) => () => {
    action()
    onDone()
  }

  return (
    <>
      {watched ? (
        <button
          className="imports-folder-menu-item"
          disabled={isWatchBusy || watched.status === 'checking'}
          type="button"
          onClick={run(() => onCheckNow(watched.sourceRoot))}
        >
          Check now
        </button>
      ) : null}
      {session &&
      isDesktop &&
      onRescan &&
      session.sourceKind === 'localFiles' ? (
        <>
          <button
            className="imports-folder-menu-item"
            disabled={pendingAction === `rescan:${session.id}:full`}
            type="button"
            onClick={run(() => onRescan(session, 'full'))}
          >
            Rescan full
          </button>
          <button
            aria-label="Rescan names only"
            className="imports-folder-menu-item"
            disabled={pendingAction === `rescan:${session.id}:namesOnly`}
            title="Rescan file names only"
            type="button"
            onClick={run(() => onRescan(session, 'namesOnly'))}
          >
            Rescan names
          </button>
        </>
      ) : null}
      {watched ? (
        <button
          className="imports-folder-menu-item"
          disabled={isWatchBusy}
          type="button"
          onClick={run(() => onStopWatching(watched.sourceRoot))}
        >
          Stop watching
        </button>
      ) : null}
      {session && canWatch ? (
        <button
          aria-label="Watch folder"
          className="imports-folder-menu-item"
          disabled={pendingAction === 'watch-add'}
          title="Watch this folder for new releases"
          type="button"
          onClick={run(() => onWatchSession(session))}
        >
          Watch
        </button>
      ) : null}
      {session ? (
        <>
          <hr />
          <button
            className="imports-folder-menu-item"
            disabled={
              Boolean(session.archivedAt) ||
              pendingAction === `archive:${session.id}`
            }
            type="button"
            onClick={run(() => onArchive(session))}
          >
            Archive
          </button>
          <button
            aria-label="Delete abandoned"
            className="imports-folder-menu-item is-danger"
            disabled={pendingAction === `delete:${session.id}`}
            title="Delete an import with no confirmed releases"
            type="button"
            onClick={run(() => onDelete(session))}
          >
            Delete
          </button>
        </>
      ) : null}
    </>
  )
}

function FolderBadges({
  entry,
  selectedSession,
}: Readonly<{
  entry: ImportFolderEntry
  selectedSession: ReleaseImportSession | null | undefined
}>) {
  const { session, watched } = entry
  const counts = diagnosticSeverityCounts(session?.diagnosticSummaries)
  const toReview = toReviewLabel(session, selectedSession)

  return (
    <span className="imports-folder-badges">
      {watched ? (
        <span
          aria-label={`Watched · ${watchStatusText(watched)}`}
          className="imports-folder-watched"
          role="img"
          title={`Watched · ${watchStatusText(watched)}`}
        >
          <Eye size={14} aria-hidden="true" />
        </span>
      ) : null}
      {session?.archivedAt ? (
        <span className="badge status-badge status-gray">Archived</span>
      ) : null}
      {watched?.status === 'error' ? (
        <span className="badge status-badge status-red">Check failed</span>
      ) : null}
      {watched && watched.newDraftIds.length > 0 ? (
        <span className="badge status-badge status-blue">
          {watched.newDraftIds.length} new
        </span>
      ) : null}
      {watched && watched.changes.length > 0 ? (
        <span className="badge status-badge status-amber">
          {watched.changes.length} changed
        </span>
      ) : null}
      {counts.error > 0 ? (
        <span className="badge status-badge status-red">
          {counts.error} {counts.error === 1 ? 'error' : 'errors'}
        </span>
      ) : null}
      {counts.warning > 0 ? (
        <span className="badge status-badge status-amber">
          {counts.warning} {counts.warning === 1 ? 'warning' : 'warnings'}
        </span>
      ) : null}
      {toReview ? (
        <span className="badge status-badge status-blue">{toReview}</span>
      ) : null}
    </span>
  )
}

function toReviewLabel(
  session: ReleaseImportSession | null,
  selectedSession: ReleaseImportSession | null | undefined,
) {
  if (!session || session.archivedAt) {
    return null
  }

  if (selectedSession?.drafts) {
    const count = selectedSession.drafts.filter((draft) =>
      draftMatchesStatusFilter(draft, 'toDo' satisfies DraftStatusFilter),
    ).length
    return count > 0 ? `${count} to review` : null
  }

  return session.status === 'readyForReview' && session.draftCount > 0
    ? 'To review'
    : null
}

function SelectedFolderDetails({
  pendingAction = null,
  session,
  watched,
  onApply,
  onDismiss,
}: ImportFolderActions &
  Readonly<{
    pendingAction?: string | null
    session: ReleaseImportSession
    watched: WatchedFolderState | null
  }>) {
  const counts = diagnosticSeverityCounts(session.diagnosticSummaries)

  return (
    <div className="imports-folder-details">
      <SessionMetrics
        errors={counts.error}
        session={session}
        warnings={counts.warning}
      />
      {watched ? (
        <>
          <p className="imports-watch-status">
            Watched · {watchStatusText(watched)}
          </p>
          <CatalogReleaseChanges
            isBusy={isWatchAction(pendingAction)}
            watched={watched}
            onApply={onApply}
            onDismiss={onDismiss}
          />
        </>
      ) : null}
    </div>
  )
}

function WatchOnlyDetails({
  pendingAction = null,
  watched,
  onApply,
  onDismiss,
}: ImportFolderActions &
  Readonly<{
    pendingAction?: string | null
    watched: WatchedFolderState
  }>) {
  return (
    <div className="imports-folder-details">
      <p className="imports-watch-status">
        Watched · {watchStatusText(watched)}
        {watched.sessionId ? '' : ' · no import yet'}
      </p>
      <CatalogReleaseChanges
        isBusy={isWatchAction(pendingAction)}
        watched={watched}
        onApply={onApply}
        onDismiss={onDismiss}
      />
    </div>
  )
}

function CatalogReleaseChanges({
  isBusy,
  watched,
  onApply,
  onDismiss,
}: ChangeActions & Readonly<{ isBusy: boolean; watched: WatchedFolderState }>) {
  return watched.changes
    .filter((changes) => changes.inCatalog)
    .map((changes) => (
      <details className="imports-watched-release" key={changes.key}>
        <summary>
          <span>{changes.title}</span>
          <span className="badge status-badge status-amber">
            Changed on disk
          </span>
        </summary>
        <CatalogChanges
          changes={changes}
          isBusy={isBusy}
          sourceRoot={watched.sourceRoot}
          onApply={onApply}
          onDismiss={onDismiss}
        />
      </details>
    ))
}

function SessionMetrics({
  errors,
  session,
  warnings,
}: Readonly<{
  errors: number
  session: ReleaseImportSession
  warnings: number
}>) {
  const loose = session.looseFileCandidateCount ?? 0
  return (
    <dl className="imports-session-metrics">
      <SessionMetric label="drafts" value={session.draftCount} />
      <SessionMetric label="tracks" value={session.trackCount} />
      <SessionMetric label="loose" tone="amber" value={loose} />
      <SessionMetric label="ignored" value={session.ignoredFileCount} />
      <SessionMetric label="warnings" tone="amber" value={warnings} />
      <SessionMetric label="errors" tone="red" value={errors} />
    </dl>
  )
}

function SessionMetric({
  label,
  tone,
  value,
}: Readonly<{ label: string; tone?: 'amber' | 'red'; value: number }>) {
  return (
    <div className={tone && value > 0 ? `is-${tone}` : undefined}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
