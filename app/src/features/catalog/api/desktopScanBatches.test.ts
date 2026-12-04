import { describe, expect, it } from 'vitest'
import type {
  DesktopAudioScanFileRequest,
  DesktopCoverScanFileRequest,
  DesktopFolderScanRequest,
} from './catalogTypes'
import { splitDesktopScan, trimCoverArtifacts } from './desktopScanBatches'

const sourceRoot = '/Music/Other/2015'

function audio(relativePath: string): DesktopAudioScanFileRequest {
  return {
    filePath: `${sourceRoot}/${relativePath}`,
    relativePath,
    sizeBytes: 1000,
    lastModifiedAt: '2026-01-01T00:00:00.000Z',
    format: 'flac',
    contentHash: null,
    audioMetadata: null,
    coverArtifact: null,
  }
}

function image(
  relativePath: string,
  sizeBytes = 100,
  contentLength = 16,
): DesktopCoverScanFileRequest {
  const fileName = relativePath.split('/').at(-1) ?? relativePath
  return {
    filePath: `${sourceRoot}/${relativePath}`,
    relativePath,
    sizeBytes,
    lastModifiedAt: '2026-01-01T00:00:00.000Z',
    format: null,
    audioMetadata: null,
    coverArtifact: {
      fileName,
      extension: '.jpg',
      contentType: 'image/jpeg',
      sizeBytes,
      contentBase64: 'A'.repeat(contentLength),
    },
  }
}

function scan(
  files: DesktopFolderScanRequest['files'],
  scanMode: DesktopFolderScanRequest['scanMode'] = 'full',
): DesktopFolderScanRequest {
  return {
    sourceRoot,
    scanMode,
    files,
    ignoredFileCount: 3,
    diagnostics: [
      {
        code: 'unsupported_extension',
        severity: 'info',
        message: 'Skipped',
        filePath: `${sourceRoot}/notes.txt`,
        relativePath: 'notes.txt',
        extension: '.txt',
        sizeBytes: null,
        source: 'scanner',
      },
    ],
  }
}

function paths(request: DesktopFolderScanRequest) {
  return request.files.map((file) => file.relativePath)
}

function attachedPaths(request: DesktopFolderScanRequest) {
  return request.files
    .filter((file) => file.coverArtifact !== null)
    .map((file) => file.relativePath)
}

describe('trimCoverArtifacts', () => {
  it('drops image bytes from folders that cannot be a release root', () => {
    const result = trimCoverArtifacts(
      scan([
        audio('Release/01.flac'),
        image('Release/cover.jpg'),
        image('Release/Scans/Booklet/page1.jpg'),
        image('Artwork only/poster.jpg'),
      ]),
    )

    expect(attachedPaths(result)).toEqual(['Release/cover.jpg'])
    expect(paths(result)).toContain('Release/Scans/Booklet/page1.jpg')
  })

  it('keeps image bytes in the parent folder of disc folders', () => {
    const result = trimCoverArtifacts(
      scan([
        audio('Release/CD1/01.flac'),
        audio('Release/CD2/01.flac'),
        image('Release/folder.jpg'),
      ]),
    )

    expect(attachedPaths(result)).toEqual(['Release/folder.jpg'])
  })

  it('caps candidates per folder but keeps the preferred cover', () => {
    const big = 30 * 1024 * 1024
    const result = trimCoverArtifacts(
      scan([
        audio('Release/01.flac'),
        image('Release/a.jpg', big),
        image('Release/b.jpg', big),
        image('Release/c.jpg', big),
        image('Release/front.jpg', 100),
      ]),
    )

    expect(attachedPaths(result)).toEqual([
      'Release/a.jpg',
      'Release/b.jpg',
      'Release/front.jpg',
    ])
  })

  it('leaves names-only scans unchanged', () => {
    const request = scan([image('Artwork only/poster.jpg')], 'namesOnly')

    expect(trimCoverArtifacts(request)).toBe(request)
  })
})

describe('splitDesktopScan', () => {
  it('sends a small scan as one request', () => {
    const request = scan([audio('A/01.flac'), image('A/cover.jpg')])

    expect(splitDesktopScan(request)).toEqual([request])
  })

  it('splits release folders into batches within the budget', () => {
    const files = ['A', 'B', 'C', 'D'].flatMap((release) => [
      audio(`${release}/01.flac`),
      audio(`${release}/02.flac`),
      image(`${release}/cover.jpg`, 3000, 3000),
    ])

    const batches = splitDesktopScan(scan(files), { budgetBytes: 8000 })

    expect(batches.length).toBeGreaterThan(1)
    expect(batches.flatMap(paths).sort()).toEqual(paths(scan(files)).sort())
    for (const batch of batches) {
      const releases = new Set(paths(batch).map((path) => path.split('/')[0]))
      for (const release of releases) {
        expect(
          batches.filter((other) =>
            paths(other).some((path) => path.startsWith(`${release}/`)),
          ),
        ).toHaveLength(1)
      }
    }
  })

  it('keeps disc folders of one release in the same batch', () => {
    const files = [
      audio('Multi/CD1/01.flac'),
      image('Multi/CD1/scan.jpg', 3000, 3000),
      audio('Multi/CD2/01.flac'),
      image('Multi/CD2/scan.jpg', 3000, 3000),
      audio('Single/01.flac'),
      image('Single/cover.jpg', 3000, 3000),
    ]

    const batches = splitDesktopScan(scan(files), { budgetBytes: 5000 })
    const multi = batches.filter((batch) =>
      paths(batch).some((path) => path.startsWith('Multi/')),
    )

    expect(multi).toHaveLength(1)
    expect(paths(multi[0])).toEqual(
      expect.arrayContaining(['Multi/CD1/01.flac', 'Multi/CD2/01.flac']),
    )
  })

  it('keeps disc folders named by a custom template in the same batch', () => {
    const files = [
      audio('Multi/# 1/01.flac'),
      image('Multi/# 1/scan.jpg', 3000, 3000),
      audio('Multi/# 2/01.flac'),
      image('Multi/# 2/scan.jpg', 3000, 3000),
      audio('Single/01.flac'),
      image('Single/cover.jpg', 3000, 3000),
    ]
    const multiBatches = (discTemplates: string[]) =>
      splitDesktopScan(scan(files), {
        budgetBytes: 5000,
        discTemplates,
      }).filter((batch) =>
        paths(batch).some((path) => path.startsWith('Multi/')),
      )

    expect(multiBatches([])).toHaveLength(2)
    expect(multiBatches(['# {disc}'])).toHaveLength(1)
  })

  it('matches custom templates with literal punctuation and titles', () => {
    const files = [
      audio('Box/Vol.1 - Early/01.flac'),
      image('Box/Vol.1 - Early/scan.jpg', 3000, 3000),
      audio('Box/Vol.2 - Late/01.flac'),
      image('Box/Vol.2 - Late/scan.jpg', 3000, 3000),
    ]

    const batches = splitDesktopScan(scan(files), {
      budgetBytes: 5000,
      discTemplates: ['Vol.{disc} - {discTitle}'],
    })

    expect(batches).toHaveLength(1)
  })

  it('keeps only the release cover bytes when one release exceeds the budget', () => {
    const files = [
      audio('Box/CD1/01.flac'),
      image('Box/CD1/scan.jpg', 3000, 3000),
      audio('Box/CD2/01.flac'),
      image('Box/CD2/scan.jpg', 3000, 3000),
      image('Box/back.jpg', 3000, 3000),
      image('Box/cover.jpg', 3000, 3000),
    ]

    const batches = splitDesktopScan(scan(files), { budgetBytes: 5000 })

    expect(batches).toHaveLength(1)
    expect(attachedPaths(batches[0])).toEqual(['Box/cover.jpg'])
    expect(paths(batches[0])).toEqual(paths(scan(files)))
  })

  it('keeps each release cover when an oversized unit holds separate releases', () => {
    const files = [
      audio('Artist/Album1/01.flac'),
      image('Artist/Album1/cover.jpg', 3000, 3000),
      image('Artist/Album1/back.jpg', 3000, 3000),
      audio('Artist/Other/01.flac'),
      image('Artist/Other/folder.jpg', 3000, 3000),
    ]

    const [batch] = splitDesktopScan(scan(files), { budgetBytes: 8000 })

    expect(attachedPaths(batch)).toEqual([
      'Artist/Album1/cover.jpg',
      'Artist/Other/folder.jpg',
    ])
  })

  it('treats mixed disc and side folders as separate releases when shrinking', () => {
    const files = [
      audio('Box/CD1/01.flac'),
      image('Box/CD1/cover.jpg', 3000, 3000),
      image('Box/CD1/back.jpg', 3000, 3000),
      audio('Box/Side A/01.flac'),
      image('Box/Side A/cover.jpg', 3000, 3000),
    ]

    const [batch] = splitDesktopScan(scan(files), { budgetBytes: 8000 })

    expect(attachedPaths(batch)).toEqual([
      'Box/CD1/cover.jpg',
      'Box/Side A/cover.jpg',
    ])
  })

  it('uses the disc templates, not the name heuristic, for release covers', () => {
    const files = [
      audio('Artist/Album1/01.flac'),
      image('Artist/Album1/cover.jpg', 3000, 3000),
      image('Artist/Album1/back.jpg', 3000, 3000),
      audio('Artist/Album2/01.flac'),
      image('Artist/Album2/cover.jpg', 3000, 3000),
    ]

    const [batch] = splitDesktopScan(scan(files), {
      budgetBytes: 8000,
      discTemplates: ['CD {disc}'],
    })

    expect(attachedPaths(batch)).toEqual([
      'Artist/Album1/cover.jpg',
      'Artist/Album2/cover.jpg',
    ])
  })

  it('drops the largest covers when a release still exceeds the budget', () => {
    const files = [
      audio('Artist/Album1/01.flac'),
      image('Artist/Album1/cover.jpg', 4000, 4000),
      audio('Artist/Other/01.flac'),
      image('Artist/Other/cover.jpg', 3000, 3000),
    ]

    const batches = splitDesktopScan(scan(files), { budgetBytes: 5000 })

    expect(batches).toHaveLength(1)
    expect(attachedPaths(batches[0])).toEqual(['Artist/Other/cover.jpg'])
    expect(
      new TextEncoder().encode(JSON.stringify(batches[0])).length,
    ).toBeLessThanOrEqual(5000)
  })

  it('sends diagnostics and ignored files only with the first batch', () => {
    const files = ['A', 'B'].flatMap((release) => [
      audio(`${release}/01.flac`),
      image(`${release}/cover.jpg`, 3000, 3000),
    ])

    const [first, ...rest] = splitDesktopScan(scan(files), {
      budgetBytes: 4000,
    })

    expect(rest.length).toBeGreaterThan(0)
    expect(first.ignoredFileCount).toBe(3)
    expect(first.diagnostics).toHaveLength(1)
    for (const batch of rest) {
      expect(batch.ignoredFileCount).toBe(0)
      expect(batch.diagnostics).toEqual([])
      expect(batch.sourceRoot).toBe(sourceRoot)
      expect(batch.scanMode).toBe('full')
    }
  })
})
