import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReleaseImportDraft } from '../catalog/catalogApi'
import {
  applyPendingDraftRatings,
  loadDraftRatings,
  saveDraftRatings,
} from './importRatings'

const catalogApi = vi.hoisted(() => ({
  loadRatingCriteria: vi.fn(),
  loadRelease: vi.fn(),
  upsertRating: vi.fn(),
}))

vi.mock('../catalog/catalogApi', () => catalogApi)

function externalTrack(id: string, position: number, extra = {}) {
  return {
    id,
    sourceKind: 'externalMetadata',
    position,
    title: id,
    artistNames: [],
    isSkipped: false,
    ...extra,
  }
}

const externalDraft = {
  id: 'draft-ext',
  sourceKind: 'externalMetadata',
  status: 'confirmed',
  createCatalogTracks: true,
  tracks: [
    externalTrack('intro', 1, { trackMode: 'releaseOnly' }),
    externalTrack('skipped', 2, { isSkipped: true }),
    externalTrack('song-a', 3),
    externalTrack('song-b', 4),
  ],
} as unknown as ReleaseImportDraft

const rating = (value: number, standout = false) => ({ value, standout })

describe('pending draft ratings', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.clearAllMocks()
    catalogApi.upsertRating.mockResolvedValue({})
    // Confirm renumbers included rows from 1, release-only rows included.
    catalogApi.loadRelease.mockResolvedValue({
      tracklist: [
        { trackId: null, isReleaseOnly: true, position: 1 },
        { trackId: 'cat-a', isReleaseOnly: false, position: 2 },
        { trackId: 'cat-b', isReleaseOnly: false, position: 3 },
      ],
    })
  })

  it('saves ratings stored under placeholder criteria with the real criteria', async () => {
    catalogApi.loadRatingCriteria.mockResolvedValue([
      { id: '019f1f55-overall', code: 'overall', isActive: true },
    ])
    saveDraftRatings(externalDraft.id, {
      release: { 'rating-criterion:overall': rating(3) },
      tracks: { 'song-a': { 'rating-criterion:overall': rating(4) } },
    })

    const error = await applyPendingDraftRatings(externalDraft, 'release-1')

    expect(error).toBeNull()
    expect(catalogApi.upsertRating).toHaveBeenCalledWith(
      'release',
      'release-1',
      '019f1f55-overall',
      3,
      false,
    )
    expect(catalogApi.upsertRating).toHaveBeenCalledWith(
      'track',
      'cat-a',
      '019f1f55-overall',
      4,
      false,
    )
    expect(loadDraftRatings(externalDraft.id)).toEqual({
      release: {},
      tracks: {},
    })
  })

  it('keeps a discard made while criteria are loading', async () => {
    catalogApi.loadRatingCriteria.mockImplementation(() => {
      saveDraftRatings(externalDraft.id, { release: {}, tracks: {} })
      return Promise.resolve([
        { id: '019f1f55-overall', code: 'overall', isActive: true },
      ])
    })
    saveDraftRatings(externalDraft.id, {
      release: { 'rating-criterion:overall': rating(3) },
      tracks: {},
    })

    await applyPendingDraftRatings(externalDraft, 'release-1')

    expect(catalogApi.upsertRating).not.toHaveBeenCalled()
    expect(loadDraftRatings(externalDraft.id)).toEqual({
      release: {},
      tracks: {},
    })
  })

  it('matches external tracks by their confirmed order', async () => {
    saveDraftRatings(externalDraft.id, {
      release: {},
      tracks: {
        'song-a': { overall: rating(4) },
        'song-b': { overall: rating(5, true) },
      },
    })

    const error = await applyPendingDraftRatings(externalDraft, 'release-1')

    expect(error).toBeNull()
    expect(catalogApi.upsertRating).toHaveBeenCalledWith(
      'track',
      'cat-a',
      'overall',
      4,
      false,
    )
    expect(catalogApi.upsertRating).toHaveBeenCalledWith(
      'track',
      'cat-b',
      'overall',
      5,
      true,
    )
  })

  it('does not write or keep ratings of release-only and skipped rows', async () => {
    saveDraftRatings(externalDraft.id, {
      release: {},
      tracks: {
        intro: { overall: rating(3) },
        skipped: { overall: rating(2) },
      },
    })

    const error = await applyPendingDraftRatings(externalDraft, 'release-1')

    expect(error).toBeNull()
    expect(catalogApi.upsertRating).not.toHaveBeenCalled()
    expect(loadDraftRatings(externalDraft.id)).toEqual({
      release: {},
      tracks: {},
    })
  })

  it('keeps only the ratings that failed to save', async () => {
    catalogApi.upsertRating.mockImplementation(
      (targetType: string, targetId: string) =>
        targetId === 'cat-b'
          ? Promise.reject(new Error('Network error'))
          : Promise.resolve({ targetType }),
    )
    saveDraftRatings(externalDraft.id, {
      release: { overall: rating(4) },
      tracks: {
        'song-a': { overall: rating(4) },
        'song-b': { overall: rating(5, true) },
      },
    })

    const error = await applyPendingDraftRatings(externalDraft, 'release-1')

    expect(error).toBe('1 rating was not saved.')
    expect(loadDraftRatings(externalDraft.id)).toEqual({
      release: {},
      tracks: { 'song-b': { overall: rating(5, true) } },
    })
  })

  it('keeps ratings changed while they were being saved', async () => {
    saveDraftRatings(externalDraft.id, {
      release: { overall: rating(3) },
      tracks: {},
    })
    catalogApi.upsertRating.mockImplementation(() => {
      saveDraftRatings(externalDraft.id, {
        release: { overall: rating(5) },
        tracks: {},
      })
      return Promise.resolve({})
    })

    await applyPendingDraftRatings(externalDraft, 'release-1')

    expect(loadDraftRatings(externalDraft.id)).toEqual({
      release: { overall: rating(5) },
      tracks: {},
    })
  })

  it('keeps ratings in memory when storage fails', () => {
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

    saveDraftRatings('draft-mem', {
      release: { overall: rating(4) },
      tracks: {},
    })

    expect(loadDraftRatings('draft-mem').release.overall).toEqual(rating(4))
    setItem.mockRestore()
    getItem.mockRestore()
  })

  it('prefers the session ratings when only saving to storage fails', () => {
    saveDraftRatings('draft-stale', {
      release: { overall: rating(2) },
      tracks: {},
    })
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('Quota exceeded')
      })

    saveDraftRatings('draft-stale', {
      release: { overall: rating(5, true) },
      tracks: {},
    })

    expect(loadDraftRatings('draft-stale').release.overall).toEqual(
      rating(5, true),
    )
    setItem.mockRestore()
  })

  it('confirms the session ratings when only saving to storage fails', async () => {
    saveDraftRatings(externalDraft.id, {
      release: { overall: rating(2) },
      tracks: {},
    })
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('Quota exceeded')
      })
    saveDraftRatings(externalDraft.id, {
      release: { overall: rating(5, true) },
      tracks: {},
    })

    const error = await applyPendingDraftRatings(externalDraft, 'release-1')

    setItem.mockRestore()
    expect(error).toBeNull()
    expect(catalogApi.upsertRating).toHaveBeenCalledTimes(1)
    expect(catalogApi.upsertRating).toHaveBeenCalledWith(
      'release',
      'release-1',
      'overall',
      5,
      true,
    )
  })
})
