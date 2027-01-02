import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  defaultCatalogDictionaries,
  findImportTrackMatches,
  searchImportTrackCandidates,
  type TrackMatch,
} from '../catalog/catalogApi'
import { trackMappingFixture } from '../imports/importDiscogsApply.testFixtures'
import { DiscogsCandidateReview } from './DiscogsCandidateReview'

vi.mock('../catalog/catalogApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../catalog/catalogApi')>()),
  findImportTrackMatches: vi.fn(),
  searchImportTrackCandidates: vi.fn(),
}))

const match: TrackMatch = {
  id: 'catalog-1',
  name: 'Another Chance (Original Mix)',
  hasNoTitle: false,
  match: 'exact',
  reason: 'titleAndArtists',
  sharedArtists: [],
  viaAlias: false,
  artists: ['Roger Sanchez'],
  durationSeconds: 250,
  release: { id: 'release-1', title: 'First Contact', position: 2 },
  hasFile: true,
}

function renderReview(onApplyDraft = vi.fn()) {
  const { detail } = trackMappingFixture()
  render(
    <DiscogsCandidateReview
      applyGroups={{
        core: true,
        artists: true,
        classification: true,
        labels: true,
        tracklist: true,
      }}
      current={{
        artists: '',
        externalSourceCount: 0,
        genres: '',
        labels: '',
        releaseDate: '',
        title: 'Another Chance',
        trackCount: 1,
        year: '2001',
      }}
      currentTracks={[
        {
          id: 'file-1',
          title: "Another Chance (S-Man's Dark Nite Mix)",
          fileName: '01.m4a',
          position: 1,
        },
      ]}
      detail={detail}
      dictionaries={defaultCatalogDictionaries}
      hasSelectedGroup
      onApplyDraft={onApplyDraft}
      onUpdateApplyGroup={vi.fn()}
    />,
  )
  return onApplyDraft
}

const apply = () =>
  screen.getByRole('button', { name: 'Apply selected Discogs fields' })

describe('Collection tracks in Discogs track mapping', () => {
  beforeEach(() => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
    vi.mocked(findImportTrackMatches).mockResolvedValue([[match], [], []])
    vi.mocked(searchImportTrackCandidates).mockResolvedValue({
      items: [
        {
          ...match,
          id: 'catalog-2',
          name: 'Afterlife',
          match: 'search',
          hasFile: false,
        },
      ],
      limit: 20,
      offset: 0,
      total: 1,
    })
  })

  afterEach(() => vi.unstubAllGlobals())

  it('uses an exact match and a searched track for rows without a file', async () => {
    const user = userEvent.setup()
    const onApplyDraft = renderReview()
    expect(apply()).toBeDisabled()

    await user.click(
      await screen.findByRole('button', {
        name: 'Use collection track for Discogs row 1',
      }),
    )
    expect(
      screen.getByText('Its file will be linked to this release'),
    ).toBeInTheDocument()
    expect(apply()).toBeDisabled()

    await user.click(
      screen.getByRole('button', {
        name: 'Choose collection track for Discogs row 3',
      }),
    )
    await user.type(
      screen.getByLabelText('Find a collection track for Discogs row 3'),
      'after',
    )
    await user.click(await screen.findByRole('radio', { name: /^Afterlife/ }))
    expect(screen.getByText('No file in the collection')).toBeInTheDocument()

    await user.click(apply())
    expect(onApplyDraft).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      [
        expect.objectContaining({
          matchKind: 'collection',
          collectionTrack: match,
        }),
        expect.objectContaining({
          matchKind: 'exact',
          currentTrackId: 'file-1',
        }),
        expect.objectContaining({
          matchKind: 'collection',
          collectionTrack: expect.objectContaining({
            id: 'catalog-2',
          }) as TrackMatch,
        }),
      ],
      undefined,
      [],
    )
  })

  it('takes a collection track back', async () => {
    const user = userEvent.setup()
    renderReview()
    await user.click(
      await screen.findByRole('button', {
        name: 'Use collection track for Discogs row 1',
      }),
    )
    await user.click(
      screen.getByRole('button', {
        name: 'Undo collection track for Discogs row 1',
      }),
    )

    expect(
      screen.getByRole('button', { name: 'Skip Discogs row 1' }),
    ).toBeInTheDocument()
  })
})
