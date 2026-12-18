import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ReleaseImportSession } from '../catalog/catalogApi'
import {
  DraftDiskChangesPanel,
  DraftWatchBadges,
} from './ImportFolderWatchPanels'
import { ImportFoldersPanel } from './ImportFoldersPanel'
import type { DraftDiskChanges } from './folderWatchDiff'
import type { WatchedFolderState } from './folderWatchStore'

const root = '/music'

const catalogChanges: DraftDiskChanges = {
  key: 'release-1',
  title: 'Album A',
  inCatalog: true,
  signature: 'signature',
  scanPaths: ['/music/A/01 New.flac'],
  changes: [
    {
      kind: 'renamed',
      path: '/music/A/01 New.flac',
      previousPath: '/music/A/01.flac',
      localAudioFileId: 'file-1',
    },
    { kind: 'missing', path: '/music/A/02.flac', localAudioFileId: 'file-2' },
  ],
}

const draftChanges: DraftDiskChanges = {
  ...catalogChanges,
  key: 'draft-1',
  inCatalog: false,
}

function watchedFolder(
  overrides: Partial<WatchedFolderState> = {},
): WatchedFolderState {
  return {
    sourceRoot: root,
    sessionId: 'session-1',
    status: 'idle',
    error: null,
    lastCheckedAt: null,
    newDraftIds: ['draft-2'],
    changes: [catalogChanges, draftChanges],
    ...overrides,
  }
}

function renderFolders(
  folder: WatchedFolderState | null,
  sessions: ReleaseImportSession[] = [],
  selectedSession: ReleaseImportSession | null = null,
) {
  const handlers = {
    onApply: vi.fn(),
    onArchive: vi.fn(),
    onCheckNow: vi.fn(),
    onDelete: vi.fn(),
    onDismiss: vi.fn(),
    onFilterChange: vi.fn(),
    onIncludeArchivedChange: vi.fn(),
    onSelect: vi.fn(),
    onStopWatching: vi.fn(),
  }
  render(
    <ImportFoldersPanel
      includeArchived={false}
      isDesktop
      pendingAction={null}
      selectedSession={selectedSession}
      sessionFilter="all"
      sessions={sessions}
      watch={folder ? { [root]: folder } : {}}
      {...handlers}
    />,
  )
  return handlers
}

function session(
  overrides: Partial<ReleaseImportSession> = {},
): ReleaseImportSession {
  return {
    id: 'session-1',
    sourceKind: 'localFiles',
    sourceRoot: root,
    scanMode: 'full',
    status: 'readyForReview',
    draftCount: 2,
    trackCount: 10,
    ignoredFileCount: 0,
    looseFileCandidateCount: 0,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    diagnostics: [],
    diagnosticSummaries: [],
    ...overrides,
  } as ReleaseImportSession
}

describe('import folder watch panels', () => {
  it('shows a watched folder once, merged into its import row', async () => {
    const user = userEvent.setup()
    const imported = session()
    const handlers = renderFolders(watchedFolder(), [imported], imported)

    expect(screen.getAllByRole('button', { name: root })).toHaveLength(1)
    expect(screen.getByText('1 new')).toBeInTheDocument()
    expect(screen.getByText('2 changed')).toBeInTheDocument()
    const menu = screen.getByRole('button', { name: 'Actions for /music' })
    await user.click(menu)
    expect(
      screen.queryByRole('button', { name: 'Watch folder' }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Check now' }))
    await user.click(menu)
    await user.click(screen.getByRole('button', { name: 'Stop watching' }))
    expect(handlers.onCheckNow).toHaveBeenCalledWith(root)
    expect(handlers.onStopWatching).toHaveBeenCalledWith(root)
  })

  it('does not offer Watch on another scan of a watched path', async () => {
    const user = userEvent.setup()
    renderFolders(watchedFolder({ sessionId: 'session-2' }), [
      session(),
      session({ id: 'session-2' }),
    ])

    const menus = screen.getAllByRole('button', { name: 'Actions for /music' })
    for (const menu of menus) {
      await user.click(menu)
      expect(
        screen.queryByRole('button', { name: 'Watch folder' }),
      ).not.toBeInTheDocument()
      await user.click(menu)
    }
  })

  it('folds folders with nothing to review', async () => {
    const user = userEvent.setup()
    const handlers = renderFolders(
      watchedFolder({ newDraftIds: [], changes: [] }),
      [session({ draftCount: 0 })],
    )

    const settled = screen.getByText('Nothing to review').closest('details')
    expect(settled).not.toBeNull()
    expect(settled).toHaveTextContent('1 folder')
    await user.click(screen.getByRole('button', { name: root }))
    expect(handlers.onSelect).toHaveBeenCalledWith('session-1')
  })

  it('keeps a watched folder without an import in the list', async () => {
    const user = userEvent.setup()
    const handlers = renderFolders(watchedFolder({ sessionId: null }))

    expect(screen.getByText(/no import yet/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Actions for /music' }))
    expect(
      screen.queryByRole('button', { name: 'Archive' }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Stop watching' }))
    expect(handlers.onStopWatching).toHaveBeenCalledWith(root)
  })

  it('lists catalog release changes and applies or dismisses them only on request', async () => {
    const user = userEvent.setup()
    const imported = session()
    const handlers = renderFolders(watchedFolder(), [imported], imported)

    await user.click(screen.getByText('Album A'))
    expect(screen.getByText('A/01.flac → A/01 New.flac')).toBeInTheDocument()
    expect(
      screen.getByText('Missing files are only flagged. Nothing is deleted.'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Apply to catalog' }))
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(handlers.onApply).toHaveBeenCalledWith(root, 'release-1')
    expect(handlers.onDismiss).toHaveBeenCalledWith(root, 'release-1')
  })

  it('reports a failed check', () => {
    renderFolders(
      watchedFolder({ status: 'error', error: 'Folder is offline' }),
    )

    expect(
      screen.getByText(/Check failed: Folder is offline/),
    ).toBeInTheDocument()
  })

  it('marks new and changed drafts', () => {
    const { container, rerender } = render(
      <DraftWatchBadges draftId="draft-1" folder={watchedFolder()} />,
    )
    expect(screen.getByText('Changed on disk')).toBeInTheDocument()

    rerender(<DraftWatchBadges draftId="draft-2" folder={watchedFolder()} />)
    expect(screen.getByText('New')).toBeInTheDocument()

    rerender(<DraftWatchBadges draftId="draft-3" folder={watchedFolder()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('offers to recreate a changed draft unless every file is missing', async () => {
    const user = userEvent.setup()
    const onRecreate = vi.fn()
    const { rerender } = render(
      <DraftDiskChangesPanel
        changes={draftChanges}
        pendingAction={null}
        sourceRoot={root}
        onRecreate={onRecreate}
      />,
    )

    expect(
      screen.getByText('Your edits in this draft will be lost.'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Recreate draft' }))
    expect(onRecreate).toHaveBeenCalledWith(root, 'draft-1')

    rerender(
      <DraftDiskChangesPanel
        changes={{ ...draftChanges, scanPaths: [] }}
        pendingAction={null}
        sourceRoot={root}
        onRecreate={onRecreate}
      />,
    )
    expect(
      screen.getByRole('button', { name: 'Recreate draft' }),
    ).toBeDisabled()
  })
})
