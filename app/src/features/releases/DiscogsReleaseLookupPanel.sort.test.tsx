import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  searchDiscogsReleases,
  type ExternalMetadataReleaseCandidateDto,
} from '../catalog/catalogApi'
import { DiscogsReleaseLookupPanel } from './DiscogsReleaseLookupPanel'

vi.mock('../catalog/catalogApi', async (original) => ({
  ...(await original<typeof import('../catalog/catalogApi')>()),
  searchDiscogsReleases: vi.fn(),
}))

function candidate(
  id: string,
  title: string,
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
    title,
    artists: ['Ninajirachi'],
    labels: [],
    formats: [],
    barcodes: [],
    trackCount: 12,
    ...overrides,
  }
}

function renderPanel() {
  render(
    <DiscogsReleaseLookupPanel
      current={{
        artists: '',
        externalSourceCount: 0,
        genres: '',
        labels: '',
        releaseDate: '',
        title: '',
        trackCount: 0,
        year: '',
      }}
      dictionaries={{} as never}
      isOpen
      mode="create"
      searchSeed={{
        artist: 'Ninajirachi',
        catalogNumber: '',
        title: 'I Love My Computer',
        trackCount: '',
        year: '',
      }}
      onApplyDraft={vi.fn()}
      onOpenChange={vi.fn()}
    />,
  )
}

function candidateTitles() {
  return screen
    .getAllByRole('article')
    .map((article) => article.querySelector('strong')?.textContent)
}

describe('DiscogsReleaseLookupPanel candidate sorting', () => {
  it('lists candidates by release date and lets the user change the order', async () => {
    vi.mocked(searchDiscogsReleases).mockResolvedValue({
      items: [
        candidate('1', 'Year only', { year: 2025 }),
        candidate('2', 'Autumn press', {
          year: 2025,
          releaseDateEvidence: {
            kind: 'fullDate',
            year: 2025,
            month: 10,
            day: 3,
          },
        }),
        candidate('3', 'Bandcamp', {
          year: 2025,
          releaseDateEvidence: {
            kind: 'fullDate',
            year: 2025,
            month: 8,
            day: 8,
          },
        }),
      ],
      limit: 25,
      total: 3,
    })
    renderPanel()

    fireEvent.click(
      screen.getByRole('button', { name: 'Search Discogs releases' }),
    )

    expect(await screen.findByText('3 candidates found.')).toBeInTheDocument()
    expect(candidateTitles()).toEqual(['Bandcamp', 'Autumn press', 'Year only'])
    expect(screen.getByText(/2025-08-08 · 12 tracks/)).toBeInTheDocument()

    const sort = screen.getByRole('combobox', { name: 'Sort candidates' })
    expect(sort).toHaveValue('releaseDate')

    fireEvent.change(sort, { target: { value: 'title' } })
    expect(candidateTitles()).toEqual(['Autumn press', 'Bandcamp', 'Year only'])

    fireEvent.change(sort, { target: { value: 'discogs' } })
    expect(candidateTitles()).toEqual(['Year only', 'Autumn press', 'Bandcamp'])
  })
})
