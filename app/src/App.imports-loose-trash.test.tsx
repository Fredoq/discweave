import { describe, expect, it, vi } from 'vitest'
import * as h from './test/appTestHarness'

type DesktopBridge = NonNullable<Window['discweaveDesktop']>

h.setupAppTestHooks()

const sourceRoot = '/Users/example/Music/Incoming'
const releaseFolder = `${sourceRoot}/Scene Delete`
const firstPath = `${releaseFolder}/01 Channel.flac`
const secondPath = `${releaseFolder}/02 View.flac`

const sessionListItem = {
  id: 'import-session-trash',
  sourceRoot,
  status: 'readyForReview',
  scanMode: 'full',
  draftCount: 0,
  trackCount: 0,
  ignoredFileCount: 0,
  looseFileCandidateCount: 2,
  createdAt: '2026-05-16T12:00:00Z',
  updatedAt: '2026-05-16T12:00:00Z',
  diagnostics: [],
  diagnosticSummaries: [],
  looseFileCandidates: null,
  drafts: [],
}

function candidate(id: string, filePath: string, decision = 'pending') {
  return {
    id,
    filePath,
    relativePath: filePath.slice(sourceRoot.length + 1),
    format: 'flac',
    sizeBytes: 1024,
    lastModifiedAt: '2026-05-16T12:00:00Z',
    contentHash: `hash-${id}`,
    durationSeconds: 120,
    codec: 'FLAC',
    quality: 'lossless',
    bitrateKbps: null,
    sampleRateHz: null,
    channels: null,
    titleHint: null,
    artistHints: [],
    albumTitleHint: null,
    albumArtistHints: [],
    trackNumber: null,
    reason: 'mixed_album_tags',
    decision,
    sourceDraftId: null,
    sourceDraftTrackId: null,
    createdAt: '2026-05-16T12:00:00Z',
    updatedAt: '2026-05-16T12:00:00Z',
  }
}

function sessionsResponse() {
  return h.jsonResponse({
    items: [sessionListItem],
    limit: 100,
    offset: 0,
    total: 1,
  })
}

function sessionDetailResponse(
  trashedIds: string[] = [],
  candidates = [
    candidate('loose-1', firstPath),
    candidate('loose-2', secondPath),
  ],
) {
  return h.jsonResponse({
    ...sessionListItem,
    looseFileCandidates: candidates.map((item) =>
      trashedIds.includes(item.id) ? { ...item, decision: 'trashed' } : item,
    ),
  })
}

function plan(mode: 'folder' | 'files', audioFiles: string[]) {
  return {
    planId: `plan-${mode}-${audioFiles.length}`,
    mode,
    folderPath: releaseFolder,
    audioFiles,
    missingFiles: [],
    otherFileCount: mode === 'folder' ? 1 : 0,
    otherFileSamples: mode === 'folder' ? ['cover.jpg'] : [],
    foreignAudioFileCount: mode === 'folder' ? 0 : 2 - audioFiles.length,
  }
}

function requestUrl(input: unknown) {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return (input as Request).url
}

function requestBody(init: RequestInit | undefined) {
  const body = init?.body
  return JSON.parse(typeof body === 'string' ? body : '{}') as unknown
}

async function withDesktopImports(
  imports: Partial<DesktopBridge['imports']>,
  run: () => Promise<void>,
) {
  const originalDesktopBridge = window.discweaveDesktop
  window.discweaveDesktop = {
    isDesktop: true,
    exports: { download: vi.fn() },
    imports: { pickAndScan: vi.fn(), ...imports },
  }
  try {
    await run()
  } finally {
    window.discweaveDesktop = originalDesktopBridge
  }
}

async function openSession() {
  const user = h.userEvent.setup()
  h.render(<h.App />)
  await user.click(await h.screen.findByText(sourceRoot))
  await h.screen.findByRole('heading', { name: 'Loose file review' })
  return user
}

describe('App import loose file Trash', () => {
  it('moves the whole folder of selected loose files to Trash', async () => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
    window.history.pushState({}, '', '/imports')
    const fetchMock = h.mockFetch(
      sessionsResponse(),
      sessionDetailResponse(),
      sessionDetailResponse(['loose-1', 'loose-2']),
      sessionsResponse(),
    )
    const planReleaseTrash = vi
      .fn()
      .mockResolvedValue(plan('folder', [firstPath, secondPath]))
    const trashRelease = vi.fn().mockResolvedValue({
      ok: true,
      mode: 'folder',
      trashedPaths: [releaseFolder],
      failedPath: null,
    })

    await withDesktopImports({ planReleaseTrash, trashRelease }, async () => {
      const user = await openSession()
      const bulkButton = h.screen.getByRole('button', {
        name: 'Move selected to Trash',
      })
      expect(bulkButton).toBeDisabled()

      await user.click(
        h.screen.getByRole('button', { name: 'Select all pending' }),
      )
      await user.click(
        h.screen.getByRole('button', { name: 'Move 2 to Trash' }),
      )
      const dialog = await h.screen.findByRole('dialog', {
        name: 'Move 2 loose files to Trash?',
      })
      expect(planReleaseTrash).toHaveBeenCalledWith({
        sourcePath: releaseFolder,
        filePaths: [firstPath, secondPath],
      })
      expect(
        await h.within(dialog).findByText('The whole folder goes to Trash'),
      ).toBeVisible()
      expect(
        h.within(dialog).getByText('1 other file (cover.jpg)'),
      ).toBeVisible()

      await user.click(
        h.within(dialog).getByRole('button', { name: 'Move to Trash' }),
      )

      expect(
        await h.screen.findByText('Loose files moved to Trash'),
      ).toBeInTheDocument()
      expect(trashRelease).toHaveBeenCalledWith({
        sourcePath: releaseFolder,
        filePaths: [firstPath, secondPath],
        planId: 'plan-folder-2',
      })
      expect(h.screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    const trashCall = fetchMock.mock.calls.find(([input]) =>
      requestUrl(input).includes(
        '/api/imports/import-session-trash/loose-file-trash',
      ),
    )
    expect(trashCall?.[1]?.method).toBe('POST')
    expect(requestBody(trashCall?.[1])).toEqual({
      candidateIds: ['loose-1', 'loose-2'],
    })
  })

  it('keeps the folder for one file and offers to select its siblings', async () => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
    window.history.pushState({}, '', '/imports')
    h.mockFetch(sessionsResponse(), sessionDetailResponse())
    const planReleaseTrash = vi
      .fn()
      .mockResolvedValueOnce(plan('files', [firstPath]))
      .mockResolvedValueOnce(plan('folder', [firstPath, secondPath]))
    const trashRelease = vi.fn()

    await withDesktopImports({ planReleaseTrash, trashRelease }, async () => {
      const user = await openSession()

      await user.click(
        h.screen.getByRole('button', {
          name: 'Move Scene Delete/01 Channel.flac to Trash',
        }),
      )
      const dialog = await h.screen.findByRole('dialog', {
        name: 'Move 1 loose file to Trash?',
      })
      expect(
        await h
          .within(dialog)
          .findByText('Only 1 file goes to Trash, the folder stays'),
      ).toBeVisible()

      await user.click(
        h.within(dialog).getByRole('button', {
          name: 'Select all 2 and trash the folder',
        }),
      )

      expect(
        await h.screen.findByRole('dialog', {
          name: 'Move 2 loose files to Trash?',
        }),
      ).toBeVisible()
      expect(planReleaseTrash).toHaveBeenLastCalledWith({
        sourcePath: releaseFolder,
        filePaths: [firstPath, secondPath],
      })
      await user.click(h.screen.getByRole('button', { name: 'Cancel' }))
      expect(h.screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(trashRelease).not.toHaveBeenCalled()
    })
  })

  it('records only the files that reached Trash when the move fails', async () => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
    window.history.pushState({}, '', '/imports')
    const fetchMock = h.mockFetch(
      sessionsResponse(),
      sessionDetailResponse(),
      sessionDetailResponse(['loose-1']),
      sessionsResponse(),
    )
    const planReleaseTrash = vi
      .fn()
      .mockResolvedValue(plan('files', [firstPath, secondPath]))
    const trashRelease = vi.fn().mockResolvedValue({
      ok: false,
      mode: 'files',
      trashedPaths: [firstPath],
      failedPath: secondPath,
      message: 'Permission denied.',
    })

    await withDesktopImports({ planReleaseTrash, trashRelease }, async () => {
      const user = await openSession()
      await user.click(
        h.screen.getByRole('button', { name: 'Select all pending' }),
      )
      await user.click(
        h.screen.getByRole('button', { name: 'Move 2 to Trash' }),
      )
      const dialog = await h.screen.findByRole('dialog', {
        name: 'Move 2 loose files to Trash?',
      })
      await h.within(dialog).findByText(/the folder stays/)
      await user.click(
        h.within(dialog).getByRole('button', { name: 'Move to Trash' }),
      )

      expect(await h.within(dialog).findByRole('alert')).toHaveTextContent(
        'Permission denied. 1 loose file was already moved to Trash.',
      )
    })

    const trashCall = fetchMock.mock.calls.find(([input]) =>
      requestUrl(input).includes('/loose-file-trash'),
    )
    expect(requestBody(trashCall?.[1])).toEqual({
      candidateIds: ['loose-1'],
    })
  })

  it('keeps already missing loose files pending after the move', async () => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
    window.history.pushState({}, '', '/imports')
    const fetchMock = h.mockFetch(
      sessionsResponse(),
      sessionDetailResponse(),
      sessionDetailResponse(['loose-1']),
      sessionsResponse(),
    )
    const planReleaseTrash = vi.fn().mockResolvedValue({
      ...plan('folder', [firstPath]),
      missingFiles: [secondPath],
    })
    const trashRelease = vi.fn().mockResolvedValue({
      ok: true,
      mode: 'folder',
      trashedPaths: [releaseFolder],
      failedPath: null,
    })

    await withDesktopImports({ planReleaseTrash, trashRelease }, async () => {
      const user = await openSession()
      await user.click(
        h.screen.getByRole('button', { name: 'Select all pending' }),
      )
      await user.click(
        h.screen.getByRole('button', { name: 'Move 2 to Trash' }),
      )
      const dialog = await h.screen.findByRole('dialog', {
        name: 'Move 2 loose files to Trash?',
      })
      expect(
        await h.within(dialog).findByText('1 file already missing'),
      ).toBeVisible()
      await user.click(
        h.within(dialog).getByRole('button', { name: 'Move to Trash' }),
      )
      expect(
        await h.screen.findByText('Loose files moved to Trash'),
      ).toBeInTheDocument()
    })

    const trashCall = fetchMock.mock.calls.find(([input]) =>
      requestUrl(input).includes('/loose-file-trash'),
    )
    expect(requestBody(trashCall?.[1])).toEqual({
      candidateIds: ['loose-1'],
    })
  })

  it('refuses to plan more folders than the desktop shell can keep', async () => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
    window.history.pushState({}, '', '/imports')
    const manyCandidates = Array.from({ length: 65 }, (_, index) =>
      candidate(
        `loose-${index}`,
        `${sourceRoot}/Folder ${index}/01 Track.flac`,
      ),
    )
    h.mockFetch(sessionsResponse(), sessionDetailResponse([], manyCandidates))
    const planReleaseTrash = vi.fn()
    const trashRelease = vi.fn()

    await withDesktopImports({ planReleaseTrash, trashRelease }, async () => {
      const user = await openSession()
      await user.click(
        h.screen.getByRole('button', { name: 'Select all pending' }),
      )
      await user.click(
        h.screen.getByRole('button', { name: 'Move 65 to Trash' }),
      )
      const dialog = await h.screen.findByRole('dialog')

      expect(await h.within(dialog).findByRole('alert')).toHaveTextContent(
        'Select files from at most 64 folders at a time.',
      )
      expect(
        h.within(dialog).getByRole('button', { name: 'Move to Trash' }),
      ).toBeDisabled()
      expect(planReleaseTrash).not.toHaveBeenCalled()
    })
  })
})
