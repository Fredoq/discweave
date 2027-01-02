import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RatingCriterion, ReleaseImportDraft } from '../catalog/catalogApi'
import {
  DraftRatingsProvider,
  ImportRatingsRetry,
  ReleaseRatingBar,
  TrackRatingDetails,
  TrackRowRating,
} from './ImportDraftRatings'
import {
  applyPendingDraftRatings,
  loadDraftRatings,
  saveDraftRatings,
} from './importRatings'

const catalogApi = vi.hoisted(() => ({
  loadRelease: vi.fn(),
  loadRatingCriteria: vi.fn(),
  loadTargetRatings: vi.fn(),
  upsertRating: vi.fn(),
}))

vi.mock('../catalog/catalogApi', () => catalogApi)

const overall: RatingCriterion = {
  id: 'overall',
  code: 'overall',
  name: 'Overall',
  targetTypes: ['release', 'track'],
  sortOrder: 0,
  isActive: true,
  isBuiltin: true,
  isProtected: true,
}

const draft = {
  id: 'draft-ratings',
  sourceKind: 'localFiles',
  status: 'ready',
  title: 'Elaenia',
  createCatalogTracks: true,
  tracks: [
    { id: 't1', position: 1, title: 'Nespole', isSkipped: false },
    {
      id: 't2',
      position: 2,
      title: 'Interlude',
      isSkipped: false,
      trackMode: 'releaseOnly',
    },
    { id: 't3', position: 3, title: 'Skipped', isSkipped: true },
  ],
} as unknown as ReleaseImportDraft

function Ratings() {
  return (
    <DraftRatingsProvider
      createCatalogTracks
      criteria={[overall]}
      draftId={draft.id}
    >
      <ReleaseRatingBar />
      {draft.tracks
        .filter((track) => !track.isSkipped)
        .map((track) => (
          <TrackRowRating key={track.id} track={track} />
        ))}
      <TrackRatingDetails track={draft.tracks[0]} />
    </DraftRatingsProvider>
  )
}

describe('import draft ratings', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('rates the release above the tracklist and tracks in their rows', async () => {
    const user = userEvent.setup()
    render(<Ratings />)

    await user.click(
      within(
        screen.getByRole('group', { name: 'Release Overall rating' }),
      ).getByRole('button', { name: '4' }),
    )
    const [rowMeter] = screen.getAllByRole('group', {
      name: 'Nespole Overall rating',
    })
    await user.click(within(rowMeter).getByRole('button', { name: '5' }))
    const [rowStandout] = screen.getAllByRole('button', {
      name: 'Nespole Overall standout',
    })
    await user.click(rowStandout)

    expect(loadDraftRatings(draft.id)).toEqual({
      release: { overall: { value: 4, standout: false } },
      tracks: { t1: { overall: { value: 5, standout: true } } },
    })
    expect(
      screen.getByText('2 ratings are saved when you confirm.'),
    ).toBeVisible()
    // The details panel shows the same track rating and can clear it.
    expect(screen.getByText('5 / 5')).toBeVisible()
    await user.click(
      screen.getByRole('button', { name: 'Clear Nespole Overall rating' }),
    )
    expect(loadDraftRatings(draft.id).tracks.t1).toEqual({})
  })

  it('keeps both ratings when the second click comes before a render', () => {
    render(<Ratings />)
    const bar = (group: string, value: string) =>
      within(screen.getAllByRole('group', { name: group })[0]).getByRole(
        'button',
        { name: value },
      )

    act(() => {
      bar('Release Overall rating', '4').click()
      bar('Nespole Overall rating', '3').click()
    })

    expect(loadDraftRatings(draft.id)).toEqual({
      release: { overall: { value: 4, standout: false } },
      tracks: { t1: { overall: { value: 3, standout: false } } },
    })
  })

  it('starts a linked row from the existing track rating', async () => {
    const user = userEvent.setup()
    catalogApi.loadTargetRatings.mockResolvedValue([
      {
        id: 'r1',
        criterionId: 'overall',
        targetType: 'track',
        targetId: 'catalog-1',
        value: 5,
        standout: true,
      },
    ])
    const linked = {
      ...draft.tracks[0],
      trackMode: 'link',
      selectedTrackId: 'catalog-1',
    } as ReleaseImportDraft['tracks'][number]
    render(
      <DraftRatingsProvider
        createCatalogTracks
        criteria={[overall]}
        draftId={draft.id}
      >
        <TrackRatingDetails track={linked} />
      </DraftRatingsProvider>,
    )

    expect(await screen.findByText('5 / 5 · linked track')).toBeVisible()
    expect(catalogApi.loadTargetRatings).toHaveBeenCalledWith('track', [
      'catalog-1',
    ])
    expect(
      screen.getByRole('button', { name: 'Nespole Overall standout' }),
    ).toHaveAttribute('aria-pressed', 'true')
    // Nothing is stored, so confirm leaves the existing rating alone.
    expect(loadDraftRatings(draft.id).tracks).toEqual({})
    expect(
      screen.getByRole('button', { name: 'Clear Nespole Overall rating' }),
    ).toBeDisabled()

    await user.click(
      within(
        screen.getByRole('group', { name: 'Nespole Overall rating' }),
      ).getByRole('button', { name: '3' }),
    )
    expect(loadDraftRatings(draft.id).tracks.t1).toEqual({
      overall: { value: 3, standout: false },
    })
    expect(screen.getByText('3 / 5')).toBeVisible()

    await user.click(
      screen.getByRole('button', { name: 'Clear Nespole Overall rating' }),
    )
    expect(screen.getByText('5 / 5 · linked track')).toBeVisible()
  })

  it('shows a linked rating before the full catalog has loaded', async () => {
    const user = userEvent.setup()
    let finishLoading: (criteria: RatingCriterion[]) => void = () => undefined
    catalogApi.loadRatingCriteria.mockReturnValue(
      new Promise<RatingCriterion[]>((resolve) => {
        finishLoading = resolve
      }),
    )
    catalogApi.loadTargetRatings.mockResolvedValue([
      {
        id: 'r1',
        criterionId: 'overall',
        targetType: 'track',
        targetId: 'catalog-1',
        value: 3,
        standout: false,
      },
    ])
    const linked = {
      ...draft.tracks[0],
      trackMode: 'link',
      selectedTrackId: 'catalog-1',
    } as ReleaseImportDraft['tracks'][number]
    render(
      <DraftRatingsProvider
        createCatalogTracks
        criteria={[{ ...overall, id: 'rating-criterion:overall' }]}
        draftId={draft.id}
      >
        <ReleaseRatingBar />
        <TrackRatingDetails track={linked} />
      </DraftRatingsProvider>,
    )
    // A rating set while the criteria load moves to the real criterion.
    await user.click(
      within(
        screen.getByRole('group', { name: 'Release Overall rating' }),
      ).getByRole('button', { name: '4' }),
    )
    finishLoading([overall])

    expect(await screen.findByText('3 / 5 · linked track')).toBeVisible()
    expect(screen.getByText('4 / 5')).toBeVisible()
    expect(loadDraftRatings(draft.id)).toEqual({
      release: { overall: { value: 4, standout: false } },
      tracks: {},
    })
  })

  it('loads the ratings of all linked rows in one request', async () => {
    catalogApi.loadTargetRatings.mockReset()
    catalogApi.loadTargetRatings.mockResolvedValue([])
    const rows = ['catalog-1', 'catalog-2'].map((selectedTrackId, index) => ({
      ...draft.tracks[0],
      id: `linked-${index}`,
      trackMode: 'link' as const,
      selectedTrackId,
    }))
    render(
      <DraftRatingsProvider
        createCatalogTracks
        criteria={[overall]}
        draftId={draft.id}
      >
        {rows.map((row) => (
          <TrackRowRating key={row.id} track={row} />
        ))}
      </DraftRatingsProvider>,
    )

    await act(async () => {})
    expect(catalogApi.loadTargetRatings).toHaveBeenCalledTimes(1)
    expect(catalogApi.loadTargetRatings).toHaveBeenCalledWith('track', [
      'catalog-1',
      'catalog-2',
    ])
  })

  it('does not rate release-only rows', () => {
    render(<Ratings />)

    expect(screen.getByTitle('Release-only rows have no rating')).toBeVisible()
    expect(
      screen.queryByRole('group', { name: 'Interlude Overall rating' }),
    ).not.toBeInTheDocument()
  })

  it('retries ratings that were not saved after confirm', async () => {
    const user = userEvent.setup()
    catalogApi.upsertRating.mockResolvedValue({})
    saveDraftRatings(draft.id, {
      release: { overall: { value: 5, standout: true } },
      tracks: {},
    })
    const confirmed = {
      ...draft,
      status: 'confirmed',
      confirmedReleaseId: 'release-1',
    } as ReleaseImportDraft
    render(<ImportRatingsRetry draft={confirmed} />)

    expect(
      screen.getByText('1 rating set during import is not saved yet.'),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Retry ratings' }))

    expect(catalogApi.upsertRating).toHaveBeenCalledWith(
      'release',
      'release-1',
      'overall',
      5,
      true,
    )
    expect(
      screen.queryByText('1 rating set during import is not saved yet.'),
    ).not.toBeInTheDocument()
  })

  it('shows ratings that fail after the panel is already on screen', () => {
    const { rerender } = render(<ImportRatingsRetry draft={draft} />)
    const confirmed = {
      ...draft,
      status: 'confirmed',
      confirmedReleaseId: 'release-1',
    } as ReleaseImportDraft
    rerender(<ImportRatingsRetry draft={confirmed} />)
    expect(screen.queryByRole('region', { name: 'Ratings' })).toBeNull()

    act(() => {
      saveDraftRatings(draft.id, {
        release: { overall: { value: 3, standout: false } },
        tracks: {},
      })
    })

    expect(
      screen.getByText('1 rating set during import is not saved yet.'),
    ).toBeVisible()
  })

  it.each([
    ['fails', false],
    ['succeeds', true],
  ])(
    'follows a confirmation write that %s while the panel is mounted',
    async (_label, succeeds) => {
      catalogApi.upsertRating.mockImplementation(() =>
        succeeds
          ? Promise.resolve({})
          : Promise.reject(new Error('Network error')),
      )
      const { rerender } = render(<ImportRatingsRetry draft={draft} />)
      act(() => {
        saveDraftRatings(draft.id, {
          release: { overall: { value: 4, standout: false } },
          tracks: {},
        })
      })
      const confirmed = {
        ...draft,
        status: 'confirmed',
        confirmedReleaseId: 'release-1',
      } as ReleaseImportDraft
      rerender(<ImportRatingsRetry draft={confirmed} />)

      await act(async () => {
        await applyPendingDraftRatings(confirmed, 'release-1')
      })

      const notice = screen.queryByText(
        '1 rating set during import is not saved yet.',
      )
      if (succeeds) {
        expect(notice).not.toBeInTheDocument()
      } else {
        expect(notice).toBeVisible()
        expect(
          screen.getByRole('button', { name: 'Retry ratings' }),
        ).toBeVisible()
        expect(screen.getByRole('button', { name: 'Discard' })).toBeVisible()
      }
    },
  )
})
