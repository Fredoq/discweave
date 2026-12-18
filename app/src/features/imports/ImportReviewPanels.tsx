import { useState } from 'react'
import type {
  ImportIssue,
  ReleaseImportDraft,
  ReleaseImportScanDiagnostic,
  ReleaseImportScanDiagnosticSummary,
  ReleaseImportSession,
} from '../catalog/catalogApi'
import { DraftWatchBadges } from './ImportFolderWatchPanels'
import { DraftTrashButton } from './ImportReleaseTrashDialog'
import {
  type DraftStatusFilter,
  draftMatchesStatusFilter,
  draftStatusFilterCounts,
  draftStatusFilterOptions,
  draftStatusLabel,
  emptyDraftFilterMessage,
} from './importDraftStatusFilter'
import type { WatchedFolderState } from './folderWatchStore'
import { diagnosticSeverityCounts } from './importFolderList'

export function ScanReportPanel({
  session,
}: Readonly<{
  session: ReleaseImportSession
}>) {
  const counts = diagnosticSeverityCounts(session.diagnosticSummaries)
  const groups = session.diagnosticSummaries ?? []
  const errors = groups.filter((group) => group.severity === 'error')

  return (
    <section className="panel catalog-panel imports-scan-report-panel">
      <div className="panel-heading">
        <div>
          <h2>Scan report</h2>
        </div>
      </div>
      <div className="imports-scan-report-body">
        <div className="imports-scan-metrics" aria-label="Scan report metrics">
          <span className="badge status-badge status-gray">
            {scanModeLabel(session.scanMode)}
          </span>
          <span className="badge status-badge status-gray">
            {session.ignoredFileCount} ignored
          </span>
          <span className="badge status-badge status-amber">
            {counts.warning} {pluralize('warning', counts.warning)}
          </span>
          <span className="badge status-badge status-red">
            {counts.error} {pluralize('error', counts.error)}
          </span>
        </div>

        {errors.length > 0 ? (
          <output className="imports-error" aria-label="Scan errors">
            {errors.map((group) => (
              <span key={group.code}>
                <strong>
                  {group.count} {group.code}:
                </strong>{' '}
                {representativeDiagnostic(session.diagnostics ?? [], group)
                  ?.message ??
                  'Open diagnostic details to review this scan error.'}
                <br />
              </span>
            ))}
          </output>
        ) : null}
        <details
          key={session.id}
          className="imports-diagnostic-groups"
          aria-labelledby="scan-diagnostic-groups-heading"
        >
          <summary id="scan-diagnostic-groups-heading">
            Diagnostic details ({groups.length} groups)
          </summary>
          {groups.length > 0 ? (
            <div className="catalog-table-wrap">
              <table className="catalog-table imports-diagnostic-table">
                <tbody>
                  {groups.map((group) => {
                    const representative = representativeDiagnostic(
                      session.diagnostics ?? [],
                      group,
                    )
                    return (
                      <tr key={`${group.severity}-${group.code}`}>
                        <td data-label="Code">
                          <strong>{group.code}</strong>
                          {representative?.message ? (
                            <span>{representative.message}</span>
                          ) : null}
                        </td>
                        <td data-label="Severity">
                          <span
                            className={`badge status-badge ${severityBadgeClass(group.severity)}`}
                          >
                            {group.severity}
                          </span>
                        </td>
                        <td data-label="Count">{group.count}</td>
                        <td data-label="Example">
                          {representative?.relativePath ?? '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="imports-status">No scan diagnostics.</p>
          )}
        </details>
      </div>
    </section>
  )
}

export function DraftsTable({
  drafts,
  selectedDraftId,
  watchedFolder,
  onSelect,
  onTrash,
}: Readonly<{
  drafts: ReleaseImportDraft[]
  selectedDraftId: string
  watchedFolder?: WatchedFolderState
  onSelect: (draftId: string) => void
  onTrash?: (draft: ReleaseImportDraft) => void
}>) {
  const [statusFilter, setStatusFilter] = useState<DraftStatusFilter>('toDo')
  const counts = draftStatusFilterCounts(drafts)
  const visibleDrafts = drafts.filter((draft) =>
    draftMatchesStatusFilter(draft, statusFilter),
  )
  const selectedDraft = drafts.find((draft) => draft.id === selectedDraftId)
  const selectedDraftIsHidden =
    selectedDraft !== undefined &&
    !draftMatchesStatusFilter(selectedDraft, statusFilter)

  return (
    <section className="panel catalog-panel">
      <div className="panel-heading imports-drafts-heading">
        <div>
          <h2>Draft releases</h2>
          <p>
            {visibleDrafts.length} shown · {drafts.length} total
          </p>
        </div>
        <div className="imports-session-filters">
          <label>
            <span className="visually-hidden">Draft status</span>
            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.currentTarget.value as DraftStatusFilter)
              }}
            >
              {draftStatusFilterOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} ({counts[option.value]})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {selectedDraftIsHidden ? (
        <p className="imports-status imports-drafts-filter-note">
          The selected {draftStatusLabel(selectedDraft.status)} release remains
          open in the editor. Change the status filter to see its row.
        </p>
      ) : null}
      {visibleDrafts.length === 0 ? (
        <p className="imports-status imports-drafts-filter-note">
          {drafts.length > 0
            ? emptyDraftFilterMessage(statusFilter)
            : 'No release drafts in this session.'}
        </p>
      ) : null}
      <div className="catalog-table-wrap">
        <table
          className={`catalog-table imports-drafts-table${onTrash ? ' has-actions' : ''}`}
        >
          <tbody>
            {visibleDrafts.map((draft) => {
              const counts = issueSeverityCounts(draft.issues)
              return (
                <tr
                  className={
                    draft.id === selectedDraftId ? 'is-selected' : undefined
                  }
                  key={draft.id}
                >
                  <td data-label="Release">
                    <button
                      aria-current={
                        draft.id === selectedDraftId ? 'true' : undefined
                      }
                      className="imports-row-select-button"
                      type="button"
                      onClick={() => onSelect(draft.id)}
                    >
                      <span className="row-title">
                        <strong>{draft.title}</strong>
                        <span>
                          {draft.artistNames.join(', ') || 'Various Artists'}
                        </span>
                      </span>
                    </button>
                    <DraftWatchBadges
                      draftId={draft.id}
                      folder={watchedFolder}
                    />
                  </td>
                  <td data-label="Status">{draft.status}</td>
                  <td data-label="Tracks">{draft.tracks.length}</td>
                  <td data-label="Issues">
                    {draft.issues.length > 0 ? (
                      <span className="badge-list imports-inline-badges">
                        {counts.warning > 0 ? (
                          <span className="badge status-badge status-amber">
                            {counts.warning}
                          </span>
                        ) : null}
                        {counts.error > 0 ? (
                          <span className="badge status-badge status-red">
                            {counts.error}
                          </span>
                        ) : null}
                        {counts.warning === 0 && counts.error === 0
                          ? draft.issues.length
                          : null}
                      </span>
                    ) : (
                      0
                    )}
                  </td>
                  {onTrash ? (
                    <td className="imports-draft-actions" data-label="Actions">
                      <DraftTrashButton draft={draft} onTrash={onTrash} />
                    </td>
                  ) : null}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function issueSeverityCounts(issues: ImportIssue[]) {
  return {
    error: issues.filter((issue) => issue.severity === 'error').length,
    warning: issues.filter((issue) => issue.severity === 'warning').length,
  }
}

function representativeDiagnostic(
  diagnostics: ReleaseImportScanDiagnostic[],
  group: ReleaseImportScanDiagnosticSummary,
) {
  return diagnostics.find(
    (diagnostic) =>
      diagnostic.code === group.code && diagnostic.severity === group.severity,
  )
}

function scanModeLabel(mode: ReleaseImportSession['scanMode']) {
  if (mode === 'full') {
    return 'Full scan'
  }

  if (mode === 'namesOnly') {
    return 'Names only'
  }

  return 'Scan mode unavailable'
}

function severityBadgeClass(
  severity: ReleaseImportScanDiagnosticSummary['severity'],
) {
  if (severity === 'warning') {
    return 'status-amber'
  }

  if (severity === 'error') {
    return 'status-red'
  }

  return 'status-gray'
}

function pluralize(label: string, count: number) {
  return count === 1 ? label : `${label}s`
}
