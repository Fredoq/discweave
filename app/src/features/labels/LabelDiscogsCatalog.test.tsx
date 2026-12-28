import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LabelDiscogsCatalog } from './LabelDiscogsCatalog'
import {
  labelDiscogsApi,
  type LabelDiscogsPage,
  type LabelDiscogsPreferences,
} from './labelDiscogsApi'
import { CatalogApiError } from '../catalog/api/httpClient'
import { createRecommendedReleaseDraft } from '../discover/discoverApi'

vi.mock('./labelDiscogsApi', () => ({
  labelDiscogsApi: {
    preferences: vi.fn(),
    search: vi.fn(),
    save: vi.fn(),
    page: vi.fn(),
    addNumber: vi.fn(),
    undoNumber: vi.fn(),
  },
}))
vi.mock('../discover/discoverApi', () => ({
  createRecommendedReleaseDraft: vi.fn(),
}))
const preferences: LabelDiscogsPreferences = {
  discogsLabelId: '398551',
  discogsLabelName: '50Weapons',
  prefixes: [],
}
const page: LabelDiscogsPage = {
  discogsLabelId: '398551',
  discogsLabelName: '50Weapons',
  page: 1,
  pages: 2,
  pageSize: 100,
  total: 144,
  items: [
    {
      externalId: '1',
      catalogNumber: '50WEAPONSLP08',
      artist: 'Shed',
      title: 'The Killer',
      year: 2012,
      format: 'LP',
      matchKind: 'unmatched',
      matches: [],
    },
    {
      externalId: '2',
      catalogNumber: 'GROOVE 141',
      artist: 'Various',
      title: 'Magazine compilation',
      year: 2013,
      format: 'CD',
      matchKind: 'catalogNumber',
      matches: [
        {
          releaseId: 'local-1',
          title: 'My compilation',
          inCollection: true,
          wanted: false,
          catalogNumbers: ['GROOVE 141'],
        },
      ],
    },
    {
      externalId: '3',
      catalogNumber: 'none',
      artist: 'Other',
      title: 'No number edition',
      year: 0,
      format: 'File',
      matchKind: 'exact',
      matches: [
        {
          releaseId: 'local-2',
          title: 'My file',
          inCollection: false,
          wanted: true,
          catalogNumbers: [],
        },
      ],
    },
  ],
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return {
    promise,
    resolve: (value: T) => {
      resolve(value)
      return Promise.resolve()
    },
  }
}
beforeEach(() => {
  vi.mocked(labelDiscogsApi.preferences).mockResolvedValue(preferences)
  vi.mocked(labelDiscogsApi.page).mockResolvedValue(page)
  vi.mocked(labelDiscogsApi.save).mockImplementation(
    (_id, discogsLabelId, prefixes) =>
      Promise.resolve({
        ...preferences,
        discogsLabelId,
        prefixes,
      }),
  )
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
async function ready() {
  const user = userEvent.setup()
  const onNavigate = vi.fn().mockReturnValue(true)
  const view = render(
    <LabelDiscogsCatalog
      labelId="label-1"
      labelName="50Weapons"
      onNavigate={onNavigate}
    />,
  )
  await screen.findByRole('link', { name: 'The Killer' })
  return { user, onNavigate, ...view }
}

describe('Discogs label catalog', () => {
  it('requires an explicit label selection and does not guess from its name', async () => {
    vi.mocked(labelDiscogsApi.preferences).mockResolvedValue({
      ...preferences,
      discogsLabelId: null,
      discogsLabelName: null,
    })
    vi.mocked(labelDiscogsApi.search).mockResolvedValue({
      items: [{ externalId: '398551', name: '50Weapons' }],
      total: 21,
    })
    const user = userEvent.setup()
    render(
      <LabelDiscogsCatalog
        labelId="label-1"
        labelName="50Weapons"
        onNavigate={() => true}
      />,
    )
    await user.click(
      await screen.findByRole('button', { name: 'Choose Discogs label' }),
    )
    expect(labelDiscogsApi.page).not.toHaveBeenCalled()
    expect(
      await screen.findByText(/Showing 1 of 21 label matches/),
    ).toBeVisible()
    await user.click(
      await screen.findByRole('radio', { name: '50Weapons #398551' }),
    )
    await user.click(screen.getByRole('button', { name: 'Use selected label' }))
    await waitFor(() => expect(labelDiscogsApi.save).toHaveBeenCalled())
    expect(labelDiscogsApi.save).toHaveBeenCalledWith(
      'label-1',
      '398551',
      [],
      expect.any(AbortSignal),
    )
    expect(
      await screen.findByRole('link', { name: 'The Killer' }),
    ).toBeVisible()
  })
  it('saves prefix filters while temporarily revealing other and unnumbered entries', async () => {
    const { user } = await ready()
    await user.click(
      screen.getByRole('button', { name: 'Catalog prefixes (all)' }),
    )
    await user.click(screen.getByRole('checkbox', { name: '50WEAPONSLP (1)' }))
    expect(labelDiscogsApi.save).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Apply filters' }))
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'Magazine compilation' }),
      ).not.toBeInTheDocument(),
    )
    expect(
      screen.queryByRole('link', { name: 'No number edition' }),
    ).not.toBeInTheDocument()
    expect(labelDiscogsApi.save).toHaveBeenCalledWith(
      'label-1',
      '398551',
      ['50WEAPONSLP'],
      expect.any(AbortSignal),
    )
    await user.click(
      screen.getByRole('button', { name: 'Show other prefixes' }),
    )
    expect(
      screen.getByRole('link', { name: 'Magazine compilation' }),
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'No number edition' }),
    ).toBeVisible()
  })
  it('discloses partial catalog coverage and preserves rows when pagination fails', async () => {
    const { user } = await ready()
    expect(screen.getByText(/3 loaded of 144/)).toHaveTextContent(
      'Filters apply only to loaded entries',
    )
    vi.mocked(labelDiscogsApi.page).mockRejectedValueOnce(
      new Error('private provider details'),
    )
    await user.click(screen.getByRole('button', { name: 'Load more releases' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Previous results are unchanged',
    )
    expect(screen.getByRole('link', { name: 'The Killer' })).toBeVisible()
    expect(
      screen.queryByText('private provider details'),
    ).not.toBeInTheDocument()
  })
  it('opens Wanted review without adding an item and deduplicates repeated clicks', async () => {
    const { user, onNavigate } = await ready()
    const request =
      deferred<Awaited<ReturnType<typeof createRecommendedReleaseDraft>>>()
    vi.mocked(createRecommendedReleaseDraft).mockReturnValue(request.promise)
    const button = screen.getByRole('button', {
      name: 'Add release The Killer',
    })
    await user.dblClick(button)
    expect(createRecommendedReleaseDraft).toHaveBeenCalledTimes(1)
    await act(() =>
      request.resolve({
        id: 'session-1',
        drafts: [{ id: 'draft-1' }],
      } as Awaited<ReturnType<typeof createRecommendedReleaseDraft>>),
    )
    expect(onNavigate).toHaveBeenCalledWith(
      '/imports?session=session-1&draft=draft-1&fromLabel=label-1',
    )
    expect(screen.getByText(/Check the release in Imports/)).toBeVisible()
  })
  it('says why a release did not open and tries the same release again', async () => {
    const { user, onNavigate } = await ready()
    vi.mocked(createRecommendedReleaseDraft).mockClear()
    vi.mocked(createRecommendedReleaseDraft)
      .mockRejectedValueOnce(
        await CatalogApiError.fromResponse(
          Response.json(
            { code: 'external_metadata.timeout', message: 'private details' },
            { status: 400 },
          ),
        ),
      )
      .mockResolvedValueOnce({
        id: 'session-1',
        drafts: [{ id: 'draft-1' }],
      } as Awaited<ReturnType<typeof createRecommendedReleaseDraft>>)
    await user.click(
      screen.getByRole('button', { name: 'Add release The Killer' }),
    )
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Discogs did not answer in time.')
    expect(alert).not.toHaveTextContent('private details')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onNavigate).toHaveBeenCalledWith(
      '/imports?session=session-1&draft=draft-1&fromLabel=label-1',
    )
    const [first, second] = vi.mocked(createRecommendedReleaseDraft).mock.calls
    expect(second.slice(0, 2)).toEqual(first.slice(0, 2))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
  it('ignores late pages after cancellation and keeps the existing catalog', async () => {
    const { user } = await ready()
    const request = deferred<LabelDiscogsPage>()
    vi.mocked(labelDiscogsApi.page).mockReturnValueOnce(request.promise)
    await user.click(screen.getByRole('button', { name: 'Load more releases' }))
    await user.click(screen.getByRole('button', { name: 'Cancel request' }))
    await act(() =>
      request.resolve({
        ...page,
        page: 2,
        items: [{ ...page.items[0], externalId: '4', title: 'Late release' }],
      }),
    )
    expect(
      screen.queryByRole('link', { name: 'Late release' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'The Killer' })).toBeVisible()
  })
  it('does not navigate to a late Wanted result after the panel is closed', async () => {
    const { user, onNavigate, unmount } = await ready()
    const request =
      deferred<Awaited<ReturnType<typeof createRecommendedReleaseDraft>>>()
    vi.mocked(createRecommendedReleaseDraft).mockReturnValue(request.promise)
    await user.click(
      screen.getByRole('button', { name: 'Add release The Killer' }),
    )
    unmount()
    await act(() =>
      request.resolve({
        id: 'session-1',
        drafts: [{ id: 'draft-1' }],
      } as Awaited<ReturnType<typeof createRecommendedReleaseDraft>>),
    )
    expect(onNavigate).not.toHaveBeenCalled()
  })
  it('shows edition and catalog number matches separately without calling unmatched entries missing', async () => {
    await ready()
    expect(screen.getByText('Exact edition match')).toBeVisible()
    expect(screen.getByText('Catalog number match')).toBeVisible()
    expect(screen.getByText('Unmatched', { exact: true })).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'My compilation' }),
    ).toHaveAttribute('href', '/releases?release=local-1')
    expect(
      screen.queryByRole('button', {
        name: 'Add release No number edition',
      }),
    ).not.toBeInTheDocument()
  })
  it('keeps saved filters unchanged when a filter write fails', async () => {
    vi.mocked(labelDiscogsApi.preferences).mockResolvedValue({
      ...preferences,
      prefixes: ['50WEAPONSLP'],
    })
    const { user } = await ready()
    await user.click(
      screen.getByRole('button', { name: 'Catalog prefixes (1)' }),
    )
    vi.mocked(labelDiscogsApi.save).mockRejectedValueOnce(
      new Error('Save failed'),
    )
    await user.click(screen.getByRole('checkbox', { name: 'GROOVE (1)' }))
    await user.click(screen.getByRole('button', { name: 'Apply filters' }))
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.getByRole('checkbox', { name: 'GROOVE (1)' })).toBeChecked()
    expect(
      screen.queryByRole('link', { name: 'Magazine compilation' }),
    ).not.toBeInTheDocument()
  })
  it('rejects a new label page after a cancelled selection and reloads its first page', async () => {
    const { user } = await ready()
    vi.mocked(labelDiscogsApi.search).mockResolvedValue({
      items: [{ externalId: '99', name: 'New label' }],
      total: 1,
    })
    const save = deferred<LabelDiscogsPreferences>()
    vi.mocked(labelDiscogsApi.save).mockReturnValueOnce(save.promise)
    await user.click(screen.getByRole('button', { name: 'Change label' }))
    await user.click(
      await screen.findByRole('radio', { name: 'New label #99' }),
    )
    await user.click(screen.getByRole('button', { name: 'Use selected label' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    const nextPreferences = {
      ...preferences,
      discogsLabelId: '99',
      discogsLabelName: 'New label',
    }
    await act(() => save.resolve(nextPreferences))
    vi.mocked(labelDiscogsApi.page).mockResolvedValueOnce({
      ...page,
      page: 2,
      discogsLabelId: '99',
      discogsLabelName: 'New label',
      items: [
        { ...page.items[0], externalId: '4', title: 'Other catalog entry' },
      ],
    })
    await user.click(screen.getByRole('button', { name: 'Load more releases' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Retry catalog')
    expect(
      screen.queryByRole('link', { name: 'Other catalog entry' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'The Killer' })).toBeVisible()
    vi.mocked(labelDiscogsApi.preferences).mockResolvedValueOnce(
      nextPreferences,
    )
    vi.mocked(labelDiscogsApi.page).mockResolvedValueOnce({
      ...page,
      page: 1,
      discogsLabelId: '99',
      discogsLabelName: 'New label',
      items: [
        { ...page.items[0], externalId: '4', title: 'Other catalog entry' },
      ],
    })
    await user.click(screen.getByRole('button', { name: 'Retry catalog' }))
    expect(
      await screen.findByRole('link', { name: 'Other catalog entry' }),
    ).toBeVisible()
    expect(
      screen.queryByRole('link', { name: 'The Killer' }),
    ).not.toBeInTheDocument()
  })
  it('retains catalog number variants while reporting raw Discogs pagination counts', async () => {
    vi.mocked(labelDiscogsApi.page).mockResolvedValueOnce({
      ...page,
      items: [
        page.items[0],
        page.items[0],
        { ...page.items[0], catalogNumber: '50WLP08' },
      ],
    })
    const user = userEvent.setup()
    render(
      <LabelDiscogsCatalog
        labelId="label-1"
        labelName="50Weapons"
        onNavigate={() => true}
      />,
    )
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'The Killer' })).toHaveLength(
        2,
      ),
    )
    expect(
      screen.getByText(/2 catalog rows shown · 3 loaded of 144/),
    ).toBeVisible()
    expect(screen.getByText('50WEAPONSLP08', { exact: true })).toBeVisible()
    expect(screen.getByText('50WLP08', { exact: true })).toBeVisible()
    await user.type(
      screen.getByRole('searchbox', { name: 'Search loaded releases' }),
      '50 wlp08',
    )
    expect(screen.getAllByRole('link', { name: 'The Killer' })).toHaveLength(1)
  })
  it('clears stale rows when retry discovers a disconnected catalog', async () => {
    const { user } = await ready()
    const save = deferred<LabelDiscogsPreferences>()
    vi.mocked(labelDiscogsApi.save).mockReturnValueOnce(save.promise)
    await user.click(screen.getByRole('button', { name: 'Disconnect catalog' }))
    await user.click(screen.getByRole('button', { name: 'Cancel request' }))
    await act(() =>
      save.resolve({
        ...preferences,
        discogsLabelId: null,
        discogsLabelName: null,
      }),
    )
    vi.mocked(labelDiscogsApi.page).mockRejectedValueOnce(
      new Error('No selection'),
    )
    await user.click(screen.getByRole('button', { name: 'Load more releases' }))
    vi.mocked(labelDiscogsApi.preferences).mockResolvedValueOnce({
      ...preferences,
      discogsLabelId: null,
      discogsLabelName: null,
    })
    await user.click(
      await screen.findByRole('button', { name: 'Retry catalog' }),
    )
    expect(
      await screen.findByRole('button', { name: 'Choose Discogs label' }),
    ).toBeVisible()
    expect(
      screen.queryByRole('link', { name: 'The Killer' }),
    ).not.toBeInTheDocument()
  })
  it('discards prefix drafts on Cancel and restores saved choices on reopening', async () => {
    const { user } = await ready()
    const trigger = screen.getByRole('button', {
      name: 'Catalog prefixes (all)',
    })
    await user.click(trigger)
    await user.click(screen.getByRole('checkbox', { name: 'GROOVE (1)' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(labelDiscogsApi.save).not.toHaveBeenCalled()
    expect(trigger).toHaveFocus()
    expect(screen.getByRole('link', { name: 'The Killer' })).toBeVisible()
    await user.click(trigger)
    expect(
      screen.getByRole('checkbox', { name: 'GROOVE (1)' }),
    ).not.toBeChecked()
    await user.click(trigger)
    expect(
      screen.queryByRole('dialog', { name: 'Select prefixes' }),
    ).not.toBeInTheDocument()
  })
  it('keeps the chooser selection for retry after save failure', async () => {
    const { user } = await ready()
    vi.mocked(labelDiscogsApi.search).mockResolvedValue({
      items: [{ externalId: '99', name: 'New label' }],
      total: 1,
    })
    vi.mocked(labelDiscogsApi.save).mockRejectedValueOnce(
      new Error('Unavailable'),
    )
    await user.click(screen.getByRole('button', { name: 'Change label' }))
    await user.click(
      await screen.findByRole('radio', { name: 'New label #99' }),
    )
    await user.click(screen.getByRole('button', { name: 'Use selected label' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be loaded',
    )
    expect(screen.getByRole('radio', { name: 'New label #99' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('link', { name: 'The Killer' })).toBeVisible()
    expect(labelDiscogsApi.save).toHaveBeenCalledTimes(1)
  })
  it('preserves the choice and retries page one after persistence succeeds but loading fails', async () => {
    const { user } = await ready()
    vi.mocked(labelDiscogsApi.search).mockResolvedValue({
      items: [{ externalId: '99', name: 'New label' }],
      total: 1,
    })
    vi.mocked(labelDiscogsApi.page)
      .mockRejectedValueOnce(new Error('Temporary catalog failure'))
      .mockResolvedValueOnce({
        ...page,
        discogsLabelId: '99',
        discogsLabelName: 'New label',
        items: [{ ...page.items[0], externalId: '4', title: 'New release' }],
      })
    await user.click(screen.getByRole('button', { name: 'Change label' }))
    await user.click(
      await screen.findByRole('radio', { name: 'New label #99' }),
    )
    await user.click(screen.getByRole('button', { name: 'Use selected label' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be loaded',
    )
    expect(screen.getByRole('radio', { name: 'New label #99' })).toBeChecked()
    expect(
      screen.getByRole('button', { name: 'Use selected label' }),
    ).toBeEnabled()
    expect(
      screen.queryByRole('link', { name: 'The Killer' }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Use selected label' }))
    expect(
      await screen.findByRole('link', { name: 'New release' }),
    ).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(labelDiscogsApi.save).toHaveBeenCalledTimes(2)
    expect(labelDiscogsApi.page).toHaveBeenCalledTimes(3)
    expect(labelDiscogsApi.page).toHaveBeenLastCalledWith(
      'label-1',
      1,
      expect.any(AbortSignal),
    )
  })
  it('ignores an aborted chooser search after reopening and a newer search', async () => {
    const { user } = await ready()
    const old = deferred<{
      items: { externalId: string; name: string }[]
      total: number
    }>()
    vi.mocked(labelDiscogsApi.search)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({
        items: [{ externalId: '99', name: 'Current result' }],
        total: 1,
      })
    await user.click(screen.getByRole('button', { name: 'Change label' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Change label' }))
    await screen.findByRole('radio', { name: 'Current result #99' })
    await act(() =>
      old.resolve({
        items: [{ externalId: '22', name: 'Old result' }],
        total: 1,
      }),
    )
    expect(
      screen.queryByRole('radio', { name: 'Old result #22' }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('radio', { name: 'Current result #99' }),
    ).toBeVisible()
    expect(labelDiscogsApi.save).not.toHaveBeenCalled()
  })
  it('does not offer old candidates after an updated search fails', async () => {
    const { user } = await ready()
    vi.mocked(labelDiscogsApi.search)
      .mockResolvedValueOnce({
        items: [{ externalId: '99', name: 'First result' }],
        total: 1,
      })
      .mockRejectedValueOnce(new Error('Unavailable'))
    await user.click(screen.getByRole('button', { name: 'Change label' }))
    await screen.findByRole('radio', { name: 'First result #99' })
    const input = screen.getByRole('searchbox', {
      name: 'Search Discogs labels',
    })
    await user.clear(input)
    await user.type(input, 'Different label')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Labels could not be searched',
    )
    expect(
      screen.queryByRole('radio', { name: 'First result #99' }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Use selected label' }),
    ).toBeDisabled()
  })
})
