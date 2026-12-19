import { describe, expect, it } from 'vitest'
import type { ExternalMetadataReleaseCandidateDto } from '../catalog/catalogApi'
import {
  discogsCandidateReleaseDateLabel,
  sortDiscogsReleaseCandidates,
} from './discogsReleaseCandidateSort'

function candidate(
  id: string,
  overrides: Partial<ExternalMetadataReleaseCandidateDto> = {},
): ExternalMetadataReleaseCandidateDto {
  return {
    source: {
      providerName: 'Discogs',
      resourceType: 'release',
      externalId: id,
      sourceUrl: `https://www.discogs.com/release/${id}`,
      attribution: 'Data provided by Discogs.',
    },
    title: id,
    artists: [],
    labels: [],
    formats: [],
    barcodes: [],
    ...overrides,
  }
}

const ids = (items: readonly ExternalMetadataReleaseCandidateDto[]) =>
  items.map((item) => item.source.externalId)

describe('sortDiscogsReleaseCandidates', () => {
  const mixed = [
    candidate('year-2025', {
      releaseDateEvidence: { kind: 'year', year: 2025 },
    }),
    candidate('legacy-year-2025', { year: 2025 }),
    candidate('full-2025-06-01', {
      releaseDateEvidence: { kind: 'fullDate', year: 2025, month: 6, day: 1 },
    }),
    candidate('undated'),
    candidate('month-2025-03', {
      releaseDateEvidence: { kind: 'yearMonth', year: 2025, month: 3 },
    }),
    candidate('full-2025-03-14', {
      releaseDateEvidence: { kind: 'fullDate', year: 2025, month: 3, day: 14 },
    }),
    candidate('year-2024', { year: 2024 }),
  ]

  it('orders by release date ascending with year-only dates after full dates', () => {
    expect(ids(sortDiscogsReleaseCandidates(mixed, 'releaseDate'))).toEqual([
      'year-2024',
      'full-2025-03-14',
      'month-2025-03',
      'full-2025-06-01',
      'year-2025',
      'legacy-year-2025',
      'undated',
    ])
  })

  it('orders newest first while keeping precise dates ahead of year-only ones', () => {
    expect(ids(sortDiscogsReleaseCandidates(mixed, 'releaseDateDesc'))).toEqual(
      [
        'full-2025-06-01',
        'full-2025-03-14',
        'month-2025-03',
        'year-2025',
        'legacy-year-2025',
        'year-2024',
        'undated',
      ],
    )
  })

  it('sorts titles naturally and breaks ties by release date', () => {
    const items = [
      candidate('b', { title: 'Vol. 10', year: 2001 }),
      candidate('a2', { title: 'vol. 2', year: 2003 }),
      candidate('a1', { title: 'Vol. 2', year: 1999 }),
      candidate('empty', { title: '' }),
    ]
    expect(ids(sortDiscogsReleaseCandidates(items, 'title'))).toEqual([
      'a1',
      'a2',
      'b',
      'empty',
    ])
  })

  it('sorts by artist and by catalog number with missing values last', () => {
    const items = [
      candidate('none', { artists: [] }),
      candidate('zed', { artists: ['Zed'], catalogNumber: 'CAT-2' }),
      candidate('abe', { artists: ['Abe'], catalogNumber: 'CAT-10' }),
    ]
    expect(ids(sortDiscogsReleaseCandidates(items, 'artist'))).toEqual([
      'abe',
      'zed',
      'none',
    ])
    expect(ids(sortDiscogsReleaseCandidates(items, 'catalogNumber'))).toEqual([
      'zed',
      'abe',
      'none',
    ])
  })

  it('keeps the Discogs match order without mutating the input', () => {
    const before = ids(mixed)
    expect(ids(sortDiscogsReleaseCandidates(mixed, 'discogs'))).toEqual(before)
    sortDiscogsReleaseCandidates(mixed, 'releaseDate')
    expect(ids(mixed)).toEqual(before)
  })
})

describe('discogsCandidateReleaseDateLabel', () => {
  it('shows the most precise known date', () => {
    expect(
      discogsCandidateReleaseDateLabel(
        candidate('x', {
          year: 2025,
          releaseDateEvidence: {
            kind: 'fullDate',
            year: 2025,
            month: 3,
            day: 4,
          },
        }),
      ),
    ).toBe('2025-03-04')
    expect(
      discogsCandidateReleaseDateLabel(
        candidate('x', {
          releaseDateEvidence: { kind: 'yearMonth', year: 2025, month: 11 },
        }),
      ),
    ).toBe('2025-11')
    expect(
      discogsCandidateReleaseDateLabel(candidate('x', { year: 1991 })),
    ).toBe('1991')
    expect(discogsCandidateReleaseDateLabel(candidate('x'))).toBeNull()
  })
})
