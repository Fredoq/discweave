import { describe, expect, it } from 'vitest'
import { defaultCatalogDictionaries } from '../catalog/catalogApi'
import type { ReleaseImportDraft } from '../catalog/catalogApi'
import { applyDiscogsReleaseToImportDraft } from './importDiscogsApply'

const localDraft = {
  id: 'draft-1',
  sourceKind: 'localFiles',
  sourcePath: '/Music/Release',
  relativePath: 'Release',
  status: 'needsReview',
  title: 'Local Release',
  type: 'album',
  catalogNumber: null,
  labelName: null,
  releaseDate: null,
  year: 2014,
  isVariousArtists: true,
  notOnLabel: true,
  artistNames: [],
  artistCredits: [],
  selectedArtistIds: [],
  artistSuggestions: [],
  labels: [],
  genres: [],
  tags: [],
  externalSources: [],
  coverPath: null,
  issues: [],
  tracks: [],
} as unknown as ReleaseImportDraft

describe('applyDiscogsReleaseToImportDraft labels', () => {
  it('keeps the Discogs label id so confirmation can match linked labels', () => {
    const draft = applyDiscogsReleaseToImportDraft({
      artists: [],
      dictionaries: defaultCatalogDictionaries,
      groups: {
        artists: false,
        classification: false,
        core: false,
        labels: true,
        tracklist: false,
      },
      draft: localDraft,
      detail: {
        source: {
          providerName: 'discogs',
          resourceType: 'release',
          externalId: '123',
          sourceUrl: 'https://www.discogs.com/release/123',
          attribution: 'Data provided by Discogs.',
        },
        title: 'PC Music Vol. 1',
        artists: ['Various'],
        year: 2015,
        trackCount: 0,
        labels: ['PC Music (3)'],
        formats: ['File'],
        catalogNumber: 'PCVOL1',
        barcodes: [],
        tracklist: [],
        identifiers: [],
        credits: [],
        draft: {
          title: 'PC Music Vol. 1',
          type: 'album',
          genres: [],
          year: 2015,
          releaseDate: null,
          artistCredits: [],
          labels: [
            {
              name: 'PC Music (3)',
              catalogNumber: 'PCVOL1',
              hasNoCatalogNumber: false,
              discogsLabelId: '631074',
            },
          ],
          tracklist: [],
          externalSources: [],
        },
      },
    })

    expect(draft.notOnLabel).toBe(false)
    expect(draft.labels).toEqual([
      {
        labelId: null,
        name: 'PC Music (3)',
        catalogNumber: 'PCVOL1',
        hasNoCatalogNumber: false,
        discogsLabelId: '631074',
      },
    ])
  })
})
