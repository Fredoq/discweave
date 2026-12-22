import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReleaseImportDraft } from '../catalog/catalogApi'
import type { StagedLocalEdit } from '../localFiles/localFileEditTypes'
import {
  buildDefaultLocalEdits,
  finishConfirmedImport,
  importEditableFiles,
  loadAutoApplyLocalEdits,
  loadOpenReleaseAfterConfirm,
  loadStagedLocalEdits,
  saveAutoApplyLocalEdits,
  saveOpenReleaseAfterConfirm,
  saveStagedLocalEdits,
} from './importLocalEdits'
import { loadDraftRatings, saveDraftRatings } from './importRatings'

const catalogApi = vi.hoisted(() => ({
  loadNamingProfiles: vi.fn(),
  loadRelease: vi.fn(),
  updateLocalAudioFile: vi.fn(),
  upsertRating: vi.fn(),
}))

vi.mock('../catalog/catalogApi', () => catalogApi)

const sourcePath = '/music/in/Artist - Album/01 track.flac'
const targetPath = '/music/in/Artist - Album (1997)/01 Song.flac'

const stagedEdit: StagedLocalEdit = {
  currentPath: sourcePath,
  targetPath,
  targetTags: { title: 'Song' },
  tagChanges: { title: 'Song' },
}

const draft = {
  id: 'draft-1',
  sourceKind: 'localFiles',
  sourcePath: '/music/in/Artist - Album',
  relativePath: 'Artist - Album',
  status: 'ready',
  title: 'Album',
  type: 'album',
  year: 1997,
  isVariousArtists: false,
  notOnLabel: false,
  artistNames: ['Artist'],
  selectedArtistIds: [],
  artistSuggestions: [],
  genres: ['House'],
  tags: [],
  issues: [],
  tracks: [
    {
      id: 'track-1',
      sourceKind: 'localFiles',
      filePath: sourcePath,
      position: 1,
      title: 'Song',
      artistNames: [],
      isSkipped: false,
    },
    {
      id: 'track-2',
      sourceKind: 'localFiles',
      filePath: '/music/in/Artist - Album/02 skipped.flac',
      title: 'Skipped',
      artistNames: [],
      isSkipped: true,
    },
  ],
} as unknown as ReleaseImportDraft

describe('import local edits', () => {
  const apply = vi.fn()
  const inspect = vi.fn()
  const onCatalogChanged = vi.fn()

  beforeEach(() => {
    window.localStorage.clear()
    window.history.pushState({}, '', '/imports')
    window.discweaveDesktop = {
      isDesktop: true,
      localEdits: { apply, inspect, preview: vi.fn() },
    } as unknown as Window['discweaveDesktop']
    catalogApi.loadRelease.mockResolvedValue({
      tracklist: [
        {
          linkedLocalFiles: [{ localAudioFileId: 'file-1', path: sourcePath }],
        },
      ],
    })
    catalogApi.updateLocalAudioFile.mockResolvedValue({})
    catalogApi.upsertRating.mockResolvedValue({})
    catalogApi.loadNamingProfiles.mockResolvedValue({
      items: [
        {
          id: 'profile-1',
          name: 'Default',
          releaseFolderTemplate: '{releaseArtists} - {title} ({year})',
          trackFileTemplate: '{position2} {title}',
          trackFileWithArtistTemplate: '{position2} {trackArtists} - {title}',
          sortOrder: 0,
          isDefault: true,
          isActive: true,
          isBuiltin: true,
        },
      ],
    })
    inspect.mockResolvedValue({
      path: sourcePath,
      format: 'flac',
      sizeBytes: 1,
      lastModifiedAt: '2026-10-04T00:00:00.000Z',
      tags: { title: 'track' },
      technical: { bitDepth: 16, durationSeconds: 1, sampleRate: 44100 },
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
    window.discweaveDesktop = undefined
  })

  it('builds editable rows from included tracks and restores a staged plan', () => {
    const files = importEditableFiles(draft, [stagedEdit])

    expect(files).toHaveLength(1)
    expect(files[0]).toMatchObject({
      rowId: 'track-1',
      localAudioFileId: '',
      currentPath: sourcePath,
      targetPath,
      trackArtists: 'Artist',
      targetTags: { title: 'Song' },
      tags: { album: 'Album', albumArtists: ['Artist'], year: 1997 },
    })
  })

  it('plans the same files and tags with and without the no title marker', async () => {
    const plan = (hasNoTitle: boolean) =>
      buildDefaultLocalEdits({
        ...draft,
        tracks: draft.tracks.map((track) => ({
          ...track,
          title: 'Untitled (Siriusmo Remix)',
          hasNoTitle,
        })),
      })

    const marked = await plan(true)

    expect(marked).toHaveLength(1)
    expect(marked[0].targetPath).toContain('01 Untitled (Siriusmo Remix).flac')
    expect(marked[0].targetTags).toMatchObject({
      title: 'Untitled (Siriusmo Remix)',
    })
    expect(marked).toEqual(await plan(false))
  })

  it('names files after main artists only, like the Releases tab', () => {
    const credited = {
      ...draft,
      tracks: [
        {
          ...draft.tracks[0],
          inheritReleaseArtistCredits: true,
          artistNames: ['Artist', 'Guest', 'Guest', 'Producer'],
          artistCredits: [
            { name: 'Guest', role: 'Featuring' },
            { name: 'Guest', role: 'Vocals' },
            { name: 'Producer', role: 'Producer' },
          ],
        },
      ],
    } as unknown as ReleaseImportDraft

    const [file] = importEditableFiles(credited, [])

    expect(file.trackArtists).toBe('Artist')
    expect(file.tags.artists).toEqual(['Artist'])
  })

  it('applies the staged plan to catalog files and opens the release', async () => {
    saveOpenReleaseAfterConfirm(true)
    saveStagedLocalEdits(draft.id, [stagedEdit])
    apply.mockResolvedValue({
      applied: true,
      operationLogPath: null,
      files: [
        {
          localAudioFileId: 'file-1',
          path: targetPath,
          format: 'flac',
          sizeBytes: 1,
          lastModifiedAt: '2026-10-04T00:00:00.000Z',
          contentHash: 'hash',
        },
      ],
    })

    const outcome = await finishConfirmedImport(
      draft,
      'release-1',
      onCatalogChanged,
    )

    expect(outcome).toEqual({ kind: 'applied', releaseId: 'release-1' })
    expect(apply).toHaveBeenCalledWith({
      files: [
        {
          localAudioFileId: 'file-1',
          currentPath: sourcePath,
          targetPath,
          tags: { title: 'Song' },
        },
      ],
    })
    expect(catalogApi.updateLocalAudioFile).toHaveBeenCalledWith(
      'file-1',
      expect.objectContaining({ path: targetPath }),
    )
    expect(
      catalogApi.updateLocalAudioFile.mock.invocationCallOrder[0],
    ).toBeLessThan(onCatalogChanged.mock.invocationCallOrder[0])
    expect(loadStagedLocalEdits(draft.id)).toEqual([])
    expect(window.location.pathname + window.location.search).toBe(
      '/releases?release=release-1',
    )
  })

  it('keeps the plan and stays on imports when applying stops partway', async () => {
    saveStagedLocalEdits(draft.id, [stagedEdit])
    apply.mockResolvedValue({
      applied: false,
      operationLogPath: '/logs/op.json',
      changes: [
        {
          currentPath: sourcePath,
          issues: [
            {
              code: 'target_exists',
              message: 'target_exists',
              severity: 'error',
            },
          ],
        },
      ],
      files: [],
    })

    const outcome = await finishConfirmedImport(
      draft,
      'release-1',
      onCatalogChanged,
    )

    expect(outcome.kind).toBe('failed')
    expect(outcome.kind === 'failed' ? outcome.message : '').toContain(
      '01 track.flac: target_exists',
    )
    expect(loadStagedLocalEdits(draft.id)).toHaveLength(1)
    expect(window.location.pathname).toBe('/imports')
  })

  it('writes nothing when a staged file is not linked to the release', async () => {
    saveStagedLocalEdits(draft.id, [stagedEdit])
    catalogApi.loadRelease.mockResolvedValue({ tracklist: [] })

    const outcome = await finishConfirmedImport(
      draft,
      'release-1',
      onCatalogChanged,
    )

    expect(outcome.kind).toBe('failed')
    expect(apply).not.toHaveBeenCalled()
  })

  it('opens the release directly when nothing is staged', async () => {
    saveAutoApplyLocalEdits(false)
    saveOpenReleaseAfterConfirm(true)
    const outcome = await finishConfirmedImport(
      draft,
      'release-1',
      onCatalogChanged,
    )

    expect(outcome.kind).toBe('applied')
    expect(apply).not.toHaveBeenCalled()
    expect(window.location.search).toBe('?release=release-1')
  })

  it('applies the default names and tags when no plan was saved', async () => {
    apply.mockResolvedValue({
      applied: true,
      operationLogPath: null,
      files: [],
    })

    const outcome = await finishConfirmedImport(
      draft,
      'release-1',
      onCatalogChanged,
    )

    expect(outcome.kind).toBe('applied')
    const [request] = apply.mock.calls[0] as [
      { files: { currentPath: string; targetPath: string; tags?: object }[] },
    ]
    expect(request.files).toHaveLength(1)
    expect(request.files[0]).toMatchObject({
      currentPath: sourcePath,
      targetPath,
      tags: { title: 'Song', album: 'Album' },
    })
  })

  it('keeps tags the import does not model in the default plan', async () => {
    apply.mockResolvedValue({
      applied: true,
      operationLogPath: null,
      files: [],
    })
    inspect.mockResolvedValue({
      path: sourcePath,
      format: 'flac',
      sizeBytes: 1,
      lastModifiedAt: '2026-10-04T00:00:00.000Z',
      tags: { title: 'track', comment: 'Ripped by me', MOOD: ['Warm'] },
      technical: { bitDepth: 16, durationSeconds: 1, sampleRate: 44100 },
    })

    await finishConfirmedImport(draft, 'release-1', onCatalogChanged)

    const [request] = apply.mock.calls[0] as [
      { files: { tags?: Record<string, unknown> }[] },
    ]
    expect(request.files[0].tags).toMatchObject({ title: 'Song' })
    expect(request.files[0].tags).not.toHaveProperty('comment')
    expect(request.files[0].tags).not.toHaveProperty('MOOD')
  })

  it('reports files whose tags could not be read instead of skipping them', async () => {
    inspect.mockRejectedValue(new Error('Permission denied'))

    const outcome = await finishConfirmedImport(
      draft,
      'release-1',
      onCatalogChanged,
    )

    expect(outcome).toEqual({
      kind: 'failed',
      releaseId: 'release-1',
      message: 'Could not read tags from 01 track.flac.',
    })
    expect(apply).not.toHaveBeenCalled()
  })

  it('prefers the session choice when only saving to storage fails', () => {
    window.localStorage.setItem('discweave.imports.autoApplyLocalEdits', 'on')
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('Quota exceeded')
      })

    saveAutoApplyLocalEdits(false)
    saveOpenReleaseAfterConfirm(true)

    expect(loadAutoApplyLocalEdits()).toBe(false)
    expect(loadOpenReleaseAfterConfirm()).toBe(true)
    setItem.mockRestore()
    saveAutoApplyLocalEdits(true)
    saveOpenReleaseAfterConfirm(false)
  })

  it('remembers preferences for the session when storage fails', () => {
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('Quota exceeded')
      })
    const getItem = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('Storage disabled')
      })

    saveOpenReleaseAfterConfirm(true)
    saveAutoApplyLocalEdits(false)

    expect(loadOpenReleaseAfterConfirm()).toBe(true)
    expect(loadAutoApplyLocalEdits()).toBe(false)
    setItem.mockRestore()
    getItem.mockRestore()
    saveAutoApplyLocalEdits(true)
    saveOpenReleaseAfterConfirm(false)
  })

  it('stays on imports by default after confirm', async () => {
    saveAutoApplyLocalEdits(false)

    const outcome = await finishConfirmedImport(
      draft,
      'release-1',
      onCatalogChanged,
    )

    expect(outcome.kind).toBe('applied')
    expect(onCatalogChanged).toHaveBeenCalled()
    expect(window.location.pathname).toBe('/imports')
  })

  it('saves pending release and track ratings, including standout', async () => {
    saveAutoApplyLocalEdits(false)
    catalogApi.loadRelease.mockResolvedValue({
      tracklist: [
        {
          trackId: 'catalog-track-1',
          isReleaseOnly: false,
          position: 1,
          linkedLocalFiles: [{ localAudioFileId: 'file-1', path: sourcePath }],
        },
      ],
    })
    saveDraftRatings(draft.id, {
      release: { overall: { value: 4, standout: false } },
      tracks: {
        'track-1': { overall: { value: 5, standout: true } },
        'track-2': { overall: { value: 3, standout: false } },
      },
    })

    const outcome = await finishConfirmedImport(
      draft,
      'release-1',
      onCatalogChanged,
    )

    expect(outcome.kind).toBe('applied')
    expect(catalogApi.upsertRating).toHaveBeenCalledWith(
      'release',
      'release-1',
      'overall',
      4,
      false,
    )
    expect(catalogApi.upsertRating).toHaveBeenCalledWith(
      'track',
      'catalog-track-1',
      'overall',
      5,
      true,
    )
    // The skipped track is not rated.
    expect(catalogApi.upsertRating).toHaveBeenCalledTimes(2)
    expect(loadDraftRatings(draft.id)).toEqual({ release: {}, tracks: {} })
  })

  it('keeps ratings and reports them when a track cannot be matched', async () => {
    saveAutoApplyLocalEdits(false)
    catalogApi.loadRelease.mockResolvedValue({ tracklist: [] })
    saveDraftRatings(draft.id, {
      release: {},
      tracks: { 'track-1': { overall: { value: 2, standout: false } } },
    })

    const outcome = await finishConfirmedImport(
      draft,
      'release-1',
      onCatalogChanged,
    )

    expect(outcome).toEqual({
      kind: 'failed',
      releaseId: 'release-1',
      message: '1 rating was not saved.',
    })
    expect(loadDraftRatings(draft.id).tracks['track-1']).toBeDefined()
    expect(window.location.pathname).toBe('/imports')
  })
})
