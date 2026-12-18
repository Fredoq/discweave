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
    mode,
    folderPath: releaseFolder,
    audioFiles,
    missingFiles: [] as string[],
    otherFileCount: mode === 'folder' ? 1 : 0,
    otherFileSamples: mode === 'folder' ? ['cover.jpg'] : [],
    foreignAudioFileCount: mode === 'folder' ? 0 : 2 - audioFiles.length,
  }
}

function planned(planId: string, ...groups: ReturnType<typeof plan>[]) {
  return { planId, groups }
}

function moved(...groups: Array<{ mode: string; trashedPaths: string[] }>) {
  return {
    ok: true,
    groups: groups.map((group) => ({ ...group, ok: true, failedPath: null })),
    failedPath: null,
  }
}

const selectionRequest = {
  groups: [{ sourcePath: releaseFolder, filePaths: [firstPath, secondPath] }],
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
  await user.click(await h.screen.findByRole('button', { name: sourceRoot }))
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
    const planLooseFileTrash = vi
      .fn()
      .mockResolvedValue(
        planned('plan-all', plan('folder', [firstPath, secondPath])),
      )
    const trashLooseFiles = vi
      .fn()
      .mockResolvedValue(
        moved({ mode: 'folder', trashedPaths: [releaseFolder] }),
      )

    await withDesktopImports(
      { planLooseFileTrash, trashLooseFiles },
      async () => {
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
        expect(planLooseFileTrash).toHaveBeenCalledWith(selectionRequest)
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
        expect(trashLooseFiles).toHaveBeenCalledWith({
          ...selectionRequest,
          planId: 'plan-all',
        })
        expect(h.screen.queryByRole('dialog')).not.toBeInTheDocument()
      },
    )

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
    const planLooseFileTrash = vi
      .fn()
      .mockResolvedValueOnce(planned('plan-one', plan('files', [firstPath])))
      .mockResolvedValueOnce(
        planned('plan-all', plan('folder', [firstPath, secondPath])),
      )
    const trashLooseFiles = vi.fn()

    await withDesktopImports(
      { planLooseFileTrash, trashLooseFiles },
      async () => {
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
            name: 'Select all 2 loose files in this folder',
          }),
        )

        expect(
          await h.screen.findByRole('dialog', {
            name: 'Move 2 loose files to Trash?',
          }),
        ).toBeVisible()
        expect(planLooseFileTrash).toHaveBeenLastCalledWith(selectionRequest)
        await user.click(h.screen.getByRole('button', { name: 'Cancel' }))
        expect(h.screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(trashLooseFiles).not.toHaveBeenCalled()
      },
    )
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
    const planLooseFileTrash = vi
      .fn()
      .mockResolvedValue(
        planned('plan-files', plan('files', [firstPath, secondPath])),
      )
    const trashLooseFiles = vi.fn().mockResolvedValue({
      ok: false,
      groups: [
        {
          ok: false,
          mode: 'files',
          trashedPaths: [firstPath],
          failedPath: secondPath,
          message: 'Permission denied.',
        },
      ],
      failedPath: secondPath,
      message: 'Permission denied.',
    })

    await withDesktopImports(
      { planLooseFileTrash, trashLooseFiles },
      async () => {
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
      },
    )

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
    const planLooseFileTrash = vi.fn().mockResolvedValue(
      planned('plan-missing', {
        ...plan('folder', [firstPath]),
        missingFiles: [secondPath],
      }),
    )
    const trashLooseFiles = vi
      .fn()
      .mockResolvedValue(
        moved({ mode: 'folder', trashedPaths: [releaseFolder] }),
      )

    await withDesktopImports(
      { planLooseFileTrash, trashLooseFiles },
      async () => {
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
      },
    )

    const trashCall = fetchMock.mock.calls.find(([input]) =>
      requestUrl(input).includes('/loose-file-trash'),
    )
    expect(requestBody(trashCall?.[1])).toEqual({
      candidateIds: ['loose-1'],
    })
  })

  it('plans any number of folders with one desktop plan', async () => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
    window.history.pushState({}, '', '/imports')
    const folderPaths = Array.from(
      { length: 80 },
      (_, index) => `${sourceRoot}/Folder ${String(index).padStart(2, '0')}`,
    )
    const manyCandidates = folderPaths.map((folderPath, index) =>
      candidate(`loose-${index}`, `${folderPath}/01 Track.flac`),
    )
    h.mockFetch(sessionsResponse(), sessionDetailResponse([], manyCandidates))
    const planLooseFileTrash = vi.fn().mockResolvedValue(
      planned(
        'plan-many',
        ...folderPaths.map((folderPath) => ({
          ...plan('folder', [`${folderPath}/01 Track.flac`]),
          folderPath,
        })),
      ),
    )
    const trashLooseFiles = vi.fn()

    await withDesktopImports(
      { planLooseFileTrash, trashLooseFiles },
      async () => {
        const user = await openSession()
        await user.click(
          h.screen.getByRole('button', { name: 'Select all pending' }),
        )
        await user.click(
          h.screen.getByRole('button', { name: 'Move 80 to Trash' }),
        )
        const dialog = await h.screen.findByRole('dialog', {
          name: 'Move 80 loose files to Trash?',
        })

        expect(h.within(dialog).getByText('80 folders')).toBeVisible()
        expect(
          h.within(dialog).getByRole('button', { name: 'Move to Trash' }),
        ).toBeEnabled()
        expect(planLooseFileTrash).toHaveBeenCalledTimes(1)
        const [request] = planLooseFileTrash.mock.calls[0] as [
          { groups: unknown[] },
        ]
        expect(request.groups).toHaveLength(80)
      },
    )
  })

  it('retries saving moved files without moving them again', async () => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
    window.history.pushState({}, '', '/imports')
    const fetchMock = h.mockFetch(
      sessionsResponse(),
      sessionDetailResponse(),
      h.jsonResponse({ code: 'server_error', message: 'Database busy.' }, 500),
      sessionDetailResponse(['loose-1', 'loose-2']),
      sessionsResponse(),
    )
    const planLooseFileTrash = vi
      .fn()
      .mockResolvedValue(
        planned('plan-all', plan('folder', [firstPath, secondPath])),
      )
    const trashLooseFiles = vi
      .fn()
      .mockResolvedValue(
        moved({ mode: 'folder', trashedPaths: [releaseFolder] }),
      )

    await withDesktopImports(
      { planLooseFileTrash, trashLooseFiles },
      async () => {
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
        await h.within(dialog).findByText('The whole folder goes to Trash')
        await user.click(
          h.within(dialog).getByRole('button', { name: 'Move to Trash' }),
        )

        expect(await h.within(dialog).findByRole('alert')).toHaveTextContent(
          '2 loose files were moved to Trash, but saving that failed.',
        )
        await user.click(
          h.within(dialog).getByRole('button', { name: 'Retry saving' }),
        )

        expect(
          await h.screen.findByText('Loose files moved to Trash'),
        ).toBeInTheDocument()
        expect(h.screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(trashLooseFiles).toHaveBeenCalledTimes(1)
      },
    )

    const recordCalls = fetchMock.mock.calls.filter(([input]) =>
      requestUrl(input).includes(
        '/api/imports/import-session-trash/loose-file-trash',
      ),
    )
    expect(recordCalls).toHaveLength(2)
    expect(requestBody(recordCalls[1][1])).toEqual({
      candidateIds: ['loose-1', 'loose-2'],
    })
  })

  it('does not reopen the dialog when the inspection ends after cancel', async () => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
    window.history.pushState({}, '', '/imports')
    h.mockFetch(sessionsResponse(), sessionDetailResponse())
    let finishPlan: (value: ReturnType<typeof planned>) => void = () => {}
    const planLooseFileTrash = vi.fn(
      () =>
        new Promise<ReturnType<typeof planned>>((resolve) => {
          finishPlan = resolve
        }),
    )

    await withDesktopImports(
      { planLooseFileTrash, trashLooseFiles: vi.fn() },
      async () => {
        const user = await openSession()
        await user.click(
          h.screen.getByRole('button', {
            name: 'Move Scene Delete/01 Channel.flac to Trash',
          }),
        )
        await h.screen.findByText('Checking loose files...')
        await user.click(h.screen.getByRole('button', { name: 'Cancel' }))
        await h.act(async () => {
          finishPlan(planned('late', plan('files', [firstPath])))
          await Promise.resolve()
        })

        expect(h.screen.queryByRole('dialog')).not.toBeInTheDocument()
      },
    )
  })
})
