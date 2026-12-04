import { describe, expect, it, vi } from 'vitest'
import * as api from './catalogApi'
import * as h from './catalogApiTestHarness'
import type { DesktopFolderScanRequest } from './catalogApi'

h.setupCatalogApiAdapterTests()

const sourceRoot = '/Users/example/Music/2015'
const coverBytes = 12 * 1024 * 1024

function release(name: string): DesktopFolderScanRequest['files'] {
  return [
    {
      filePath: `${sourceRoot}/${name}/01 Track.flac`,
      relativePath: `${name}/01 Track.flac`,
      format: 'flac',
      sizeBytes: 12,
      lastModifiedAt: '2026-05-16T12:00:00Z',
      contentHash: null,
      audioMetadata: null,
      coverArtifact: null,
    },
    {
      filePath: `${sourceRoot}/${name}/cover.jpg`,
      relativePath: `${name}/cover.jpg`,
      format: null,
      sizeBytes: coverBytes,
      lastModifiedAt: '2026-05-16T12:00:00Z',
      audioMetadata: null,
      coverArtifact: {
        fileName: 'cover.jpg',
        extension: '.jpg',
        contentType: 'image/jpeg',
        sizeBytes: coverBytes,
        contentBase64: 'A'.repeat(coverBytes),
      },
    },
  ]
}

function session() {
  return h.jsonResponse({
    id: 'import-session-1',
    sourceRoot,
    status: 'readyForReview',
    draftCount: 0,
    trackCount: 0,
    ignoredFileCount: 0,
    createdAt: '2026-05-16T12:00:00Z',
    updatedAt: '2026-05-16T12:00:00Z',
    drafts: [],
  })
}

describe('catalog API desktop scan batches', () => {
  it('creates a large desktop scan with follow-up appends to the same import', async () => {
    const fetchMock = vi
      .fn<Window['fetch']>()
      .mockImplementation((url) =>
        Promise.resolve(
          (url as string).startsWith('/api/settings/import-patterns')
            ? h.jsonResponse({ items: [], limit: 100, offset: 0, total: 0 })
            : session(),
        ),
      )
    vi.stubGlobal('fetch', fetchMock)

    await api.createDesktopFolderScan({
      sourceRoot,
      scanMode: 'full',
      ignoredFileCount: 0,
      diagnostics: [],
      files: ['A', 'B', 'C', 'D'].flatMap(release),
    })

    const calls = fetchMock.mock.calls.filter(
      ([url]) => !(url as string).startsWith('/api/settings/import-patterns'),
    )
    const urls = calls.map(([url]) => url)
    expect(urls[0]).toBe('/api/imports/desktop-folder-scans')
    expect(urls.length).toBeGreaterThan(1)
    expect(urls.slice(1)).toEqual(
      urls
        .slice(1)
        .map(() => '/api/imports/import-session-1/desktop-folder-scans'),
    )
    for (const [, init] of calls) {
      expect((init?.body as string).length).toBeLessThan(40 * 1024 * 1024)
    }
  })

  it('loads disc templates before shrinking an oversized scan', async () => {
    const fetchMock = vi.fn<Window['fetch']>().mockImplementation((url) =>
      Promise.resolve(
        (url as string).startsWith('/api/settings/import-patterns')
          ? h.jsonResponse({
              items: [
                {
                  id: 'pattern-1',
                  kind: 'discFolder',
                  template: 'CD {disc}',
                  sortOrder: 10,
                  isActive: true,
                  isBuiltin: true,
                },
              ],
              limit: 100,
              offset: 0,
              total: 1,
            })
          : session(),
      ),
    )
    vi.stubGlobal('fetch', fetchMock)
    const [album1Audio, album1Cover] = release('Artist/Album1')
    const [album2Audio, album2Cover] = release('Artist/Album2')
    const album1Back = {
      ...album1Cover,
      filePath: `${sourceRoot}/Artist/Album1/back.jpg`,
      relativePath: 'Artist/Album1/back.jpg',
    }

    await api.createDesktopFolderScan({
      sourceRoot,
      scanMode: 'full',
      ignoredFileCount: 0,
      diagnostics: [],
      files: [album1Audio, album1Cover, album1Back, album2Audio, album2Cover],
    })

    const sent = fetchMock.mock.calls
      .filter(([url]) => (url as string).includes('desktop-folder-scans'))
      .flatMap(([, init]) => {
        const body = JSON.parse(init?.body as string) as
          | DesktopFolderScanRequest
          | { scan: DesktopFolderScanRequest }
        return 'scan' in body ? body.scan.files : body.files
      })
    expect(
      sent
        .filter((file) => file.coverArtifact !== null)
        .map((file) => file.relativePath),
    ).toEqual(['Artist/Album1/cover.jpg', 'Artist/Album2/cover.jpg'])
  })
})
