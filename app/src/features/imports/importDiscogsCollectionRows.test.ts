import { describe, expect, it } from 'vitest'
import {
  defaultCatalogDictionaries,
  type ReleaseImportDraft,
  type TrackMatch,
} from '../catalog/catalogApi'
import {
  buildDiscogsTrackMapping,
  isCompleteDiscogsTrackMapping,
  withCollectionTrack,
} from '../releases/discogsTrackMapping'
import { applyDiscogsReleaseToImportDraft } from './importDiscogsApply'
import {
  localTrack,
  trackMappingFixture,
} from './importDiscogsApply.testFixtures'
import { orderedWithCollectionRows } from './importCollectionRows'
import { localDraftLookupTracks } from './importHelpers'
import { importEditableFiles } from './importLocalEdits'

function collectionTrack(id: string, name: string): TrackMatch {
  return {
    id,
    name,
    hasNoTitle: false,
    match: 'exact',
    reason: 'titleAndArtists',
    sharedArtists: [],
    viaAlias: false,
    artists: ['Roger Sanchez'],
    versionYear: 2001,
    durationSeconds: 250,
    hasFile: true,
  }
}

function applyWithCollection(
  tracks: ReleaseImportDraft['tracks'],
  collectionIndexes: number[],
  keptTrackIds: string[] = [],
) {
  const { detail, draft } = trackMappingFixture()
  const folderDraft = { ...draft, tracks }
  const currentTracks = localDraftLookupTracks(folderDraft) ?? []
  const titles = detail.draft.tracklist.map(({ title }) => title)
  const trackMapping = buildDiscogsTrackMapping(
    currentTracks,
    detail.draft.tracklist,
  ).map((row) =>
    collectionIndexes.includes(row.discogsTrackIndex)
      ? withCollectionTrack(
          row,
          collectionTrack(
            `catalog-${row.discogsTrackIndex}`,
            `${titles[row.discogsTrackIndex]} (mine)`,
          ),
        )
      : row,
  )
  return applyDiscogsReleaseToImportDraft({
    artists: [],
    detail,
    dictionaries: defaultCatalogDictionaries,
    draft: folderDraft,
    groups: {
      core: true,
      artists: true,
      classification: true,
      labels: true,
      tracklist: true,
    },
    keptTrackIds,
    trackMapping,
  })
}

const fileTitle = "Another Chance (S-Man's Dark Nite Mix)"

describe('Discogs rows that use collection tracks', () => {
  it('adds linked rows without a file around the imported file', () => {
    const result = applyWithCollection(
      [localTrack('file-1', fileTitle, '01.m4a', 1)],
      [0, 2],
    )

    expect(
      result.tracks.map(({ position, title }) => [position, title]),
    ).toEqual([
      [1, 'Another Chance (Original Mix) (mine)'],
      [2, fileTitle],
      [3, 'Another Chance (Afterlife Mix) (mine)'],
    ])
    expect(result.tracks[0]).toMatchObject({
      sourceKind: 'localFiles',
      filePath: null,
      trackMode: 'link',
      selectedTrackId: 'catalog-0',
      titleBeforeLink: 'Another Chance (Original Mix)',
      durationSeconds: 250,
      versionYear: 2001,
      hasExplicitVersionYear: true,
    })
    expect(result.tracks[1].id).toBe('file-1')
  })

  it('replaces earlier collection rows when the tracklist is applied again', () => {
    const first = applyWithCollection(
      [localTrack('file-1', fileTitle, '01.m4a', 1)],
      [0, 2],
    )
    const second = applyWithCollection(first.tracks, [0, 2])

    expect(second.tracks).toHaveLength(3)
    expect(second.tracks.map(({ position }) => position)).toEqual([1, 2, 3])
  })

  it('moves a kept file whose position a collection track takes', () => {
    const result = applyWithCollection(
      [
        localTrack('file-1', fileTitle, '01.m4a', 1),
        localTrack('file-2', 'Bonus beats', '02.m4a', 3),
      ],
      [0, 2],
      ['file-2'],
    )

    expect(
      result.tracks.map(({ id, position }) => [id, position]).at(-1),
    ).toEqual(['file-2', 4])
    expect(new Set(result.tracks.map(({ position }) => position)).size).toBe(4)
  })

  it('numbers each side separately', () => {
    const row = (id: string, side: string, position: number) => ({
      ...localTrack(id, id, `${id}.m4a`, position),
      side,
    })
    const ordered = orderedWithCollectionRows(
      [row('kept-b1', 'B', 1), row('kept-a1', 'A', 1), row('a1', 'A', 1)],
      new Set(['a1']),
    )

    expect(
      ordered.map(({ id, side, position }) => [id, side, position]),
    ).toEqual([
      ['a1', 'A', 1],
      ['kept-a1', 'A', 2],
      ['kept-b1', 'B', 1],
    ])
  })

  it('offers only rows with a file for matching and for file edits', () => {
    const result = applyWithCollection(
      [localTrack('file-1', fileTitle, '01.m4a', 1)],
      [0, 2],
    )

    expect(localDraftLookupTracks(result)?.map(({ id }) => id)).toEqual([
      'file-1',
    ])
    expect(importEditableFiles(result, []).map(({ rowId }) => rowId)).toEqual([
      'file-1',
    ])
  })

  it('needs a chosen track for a collection row', () => {
    const { detail } = trackMappingFixture()
    const mapping = detail.draft.tracklist.map((_, discogsTrackIndex) => ({
      currentTrackId: null,
      currentTrackIndex: null,
      discogsTrackIndex,
      matchKind: 'collection' as const,
      reason: '',
    }))

    expect(
      isCompleteDiscogsTrackMapping([], detail.draft.tracklist, mapping),
    ).toBe(false)
  })
})
