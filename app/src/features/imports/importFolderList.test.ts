import { describe, expect, it } from 'vitest'
import type { ReleaseImportSession } from '../catalog/catalogApi'
import type { WatchedFolderState } from './folderWatchStore'
import {
  folderNameParts,
  groupImportFolders,
  importFolderEntries,
} from './importFolderList'

function session(
  id: string,
  sourceRoot: string,
  overrides: Partial<ReleaseImportSession> = {},
) {
  return {
    id,
    sourceKind: 'localFiles',
    sourceRoot,
    status: 'readyForReview',
    draftCount: 3,
    looseFileCandidateCount: 0,
    ...overrides,
  } as ReleaseImportSession
}

function watched(
  sourceRoot: string,
  overrides: Partial<WatchedFolderState> = {},
): WatchedFolderState {
  return {
    sourceRoot,
    sessionId: null,
    status: 'idle',
    error: null,
    lastCheckedAt: null,
    newDraftIds: [],
    changes: [],
    ...overrides,
  }
}

describe('import folder list', () => {
  it('joins a watched folder to its import instead of listing it twice', () => {
    const entries = importFolderEntries(
      [session('a', '/music/2022')],
      { '/music/2022': watched('/music/2022', { sessionId: 'a' }) },
      true,
    )

    expect(entries).toHaveLength(1)
    expect(entries[0].watched?.sourceRoot).toBe('/music/2022')
  })

  it('attaches a watch to one import when a folder has several scans', () => {
    const entries = importFolderEntries(
      [session('old', '/music/2022'), session('new', '/music/2022')],
      { '/music/2022': watched('/music/2022', { sessionId: 'new' }) },
      true,
    )

    expect(entries.map((entry) => Boolean(entry.watched))).toEqual([
      false,
      true,
    ])
  })

  it('keeps a completed import with loose files on top', () => {
    const entries = importFolderEntries(
      [
        session('a', '/music/2022', {
          status: 'completed',
          looseFileCandidateCount: 2,
        }),
      ],
      {},
      true,
    )

    expect(groupImportFolders(entries, '').active).toHaveLength(1)
  })

  it('adds watched folders without a listed import only when unfiltered', () => {
    const watch = { '/music/new': watched('/music/new') }

    expect(importFolderEntries([], watch, true)).toHaveLength(1)
    expect(importFolderEntries([], watch, false)).toHaveLength(0)
  })

  it('folds finished, empty and archived imports but keeps the selected one', () => {
    const entries = importFolderEntries(
      [
        session('open', '/music/2022'),
        session('done', '/music/2021', { status: 'completed' }),
        session('empty', '/music/2020', { draftCount: 0 }),
        session('archived', '/music/2019', { archivedAt: '2026-01-01' }),
        session('selected', '/music/2018', { draftCount: 0 }),
      ],
      {},
      true,
    )

    const groups = groupImportFolders(entries, 'selected')

    expect(groups.active.map((entry) => entry.key)).toEqual([
      'open',
      'selected',
    ])
    expect(groups.settled.map((entry) => entry.key)).toEqual([
      'done',
      'empty',
      'archived',
    ])
  })

  it('keeps an empty import on top while its watched folder has news', () => {
    const entries = importFolderEntries(
      [session('a', '/music/2020', { draftCount: 0 })],
      {
        '/music/2020': watched('/music/2020', {
          sessionId: 'a',
          newDraftIds: ['draft-1'],
        }),
      },
      true,
    )

    expect(groupImportFolders(entries, '').active).toHaveLength(1)
  })

  it('splits a folder path into name and parent', () => {
    expect(folderNameParts('/music/Other/2022/')).toEqual({
      name: '2022',
      parent: '/music/Other',
      shortParent: '/music/Other',
    })
    expect(folderNameParts('/Users/me/Music/Other/2022').shortParent).toBe(
      '…/Music/Other',
    )
    expect(folderNameParts(null).name).toBe('External metadata import')
  })
})
