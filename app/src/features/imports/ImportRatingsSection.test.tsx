import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RatingCriterion, ReleaseImportDraft } from '../catalog/catalogApi'
import { ImportRatingsSection } from './ImportRatingsSection'
import { loadDraftRatings, saveDraftRatings } from './importRatings'

const catalogApi = vi.hoisted(() => ({
  loadRelease: vi.fn(),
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

describe('ImportRatingsSection', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('stores release and track ratings for confirm', async () => {
    const user = userEvent.setup()
    render(<ImportRatingsSection criteria={[overall]} draft={draft} />)

    const releaseMeter = screen.getByRole('group', {
      name: 'Release Overall rating',
    })
    await user.click(releaseMeter.querySelectorAll('button')[3])
    const trackMeter = screen.getByRole('group', {
      name: 'Nespole Overall rating',
    })
    await user.click(trackMeter.querySelectorAll('button')[4])
    await user.click(
      screen.getByRole('button', { name: 'Nespole Overall standout' }),
    )

    expect(loadDraftRatings(draft.id)).toEqual({
      release: { overall: { value: 4, standout: false } },
      tracks: { t1: { overall: { value: 5, standout: true } } },
    })
    expect(
      screen.getByText('2 ratings are saved when you confirm.'),
    ).toBeVisible()
  })

  it('hides skipped tracks and does not rate release-only rows', () => {
    render(<ImportRatingsSection criteria={[overall]} draft={draft} />)

    expect(screen.queryByText('Skipped')).not.toBeInTheDocument()
    expect(screen.getByText('Release-only row')).toBeVisible()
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
    render(<ImportRatingsSection criteria={[overall]} draft={confirmed} />)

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
})
