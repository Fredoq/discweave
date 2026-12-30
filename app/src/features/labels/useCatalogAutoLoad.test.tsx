import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LabelDiscogsCatalog } from './LabelDiscogsCatalog'
import { labelDiscogsApi, type LabelDiscogsRelease } from './labelDiscogsApi'

vi.mock('./labelDiscogsApi', () => ({
  labelDiscogsApi: {
    preferences: vi.fn(),
    save: vi.fn(),
    page: vi.fn(),
    addNumber: vi.fn(),
    undoNumber: vi.fn(),
  },
}))

type Kind = LabelDiscogsRelease['matchKind']
const release = (page: number, matchKind: Kind): LabelDiscogsRelease => ({
  externalId: `${page}-${matchKind}`,
  catalogNumber: `ABC${page}`,
  artist: 'Artist',
  title: `${matchKind} ${page}`,
  year: 2012,
  format: 'LP',
  matchKind,
  matches:
    matchKind === 'unmatched'
      ? []
      : [
          {
            releaseId: `release-${page}`,
            title: `Recorded ${page}`,
            inCollection: true,
            wanted: false,
            catalogNumbers: ['XYZ1'],
          },
        ],
})

function servePages(pages: number, rows: Record<number, Kind[]>) {
  vi.mocked(labelDiscogsApi.page).mockImplementation((_id, page) =>
    Promise.resolve({
      discogsLabelId: '1',
      discogsLabelName: 'Label',
      page,
      pages,
      pageSize: 100,
      total: pages * 100,
      items: (rows[page] ?? ['exact']).map((kind) => release(page, kind)),
    }),
  )
}
const loadedPages = () =>
  vi.mocked(labelDiscogsApi.page).mock.calls.map((call) => call[1])

beforeEach(() => {
  vi.mocked(labelDiscogsApi.preferences).mockResolvedValue({
    discogsLabelId: '1',
    discogsLabelName: 'Label',
    prefixes: [],
  })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  window.sessionStorage.clear()
})

async function open(filter?: string) {
  const user = userEvent.setup()
  render(
    <LabelDiscogsCatalog
      labelId="label-1"
      labelName="Label"
      onNavigate={() => true}
    />,
  )
  await screen.findByRole('link', { name: 'exact 1' })
  if (filter)
    await user.click(
      screen.getByRole('button', { name: new RegExp(`^${filter}`) }),
    )
  return user
}

describe('Automatic catalog loading', () => {
  it('loads pages until the filter has a row, and again on request', async () => {
    servePages(6, { 3: ['unmatched'], 5: ['unmatched'] })
    const user = await open()
    expect(loadedPages()).toEqual([1])

    await user.click(screen.getByRole('button', { name: /^Needs review/ }))
    expect(
      await screen.findByRole('link', { name: 'unmatched 3' }),
    ).toBeVisible()
    expect(loadedPages()).toEqual([1, 2, 3])

    await user.click(screen.getByRole('button', { name: 'Load more releases' }))
    expect(
      await screen.findByRole('link', { name: 'unmatched 5' }),
    ).toBeVisible()
    expect(loadedPages()).toEqual([1, 2, 3, 4, 5])
  })

  it('says that nothing matches only after the whole catalog', async () => {
    servePages(3, {})
    await open('Needs review')
    expect(
      await screen.findByText(
        'No releases in this catalog match these filters.',
      ),
    ).toBeVisible()
    expect(loadedPages()).toEqual([1, 2, 3])
  })

  it('pauses after ten pages of a large catalog', async () => {
    servePages(50, {})
    const user = await open('Needs review')
    await waitFor(() => expect(loadedPages()).toHaveLength(11))
    expect(
      await screen.findByText('No loaded releases match these filters.'),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Load more releases' }))
    await waitFor(() => expect(loadedPages()).toHaveLength(21))
    expect(
      await screen.findByText('No loaded releases match these filters.'),
    ).toBeVisible()
    expect(loadedPages()).toHaveLength(21)
  })

  it('stops when cancelled or when Discogs fails', async () => {
    servePages(5, {})
    const user = await open()
    vi.mocked(labelDiscogsApi.page).mockReturnValue(new Promise(() => {}))
    await user.click(screen.getByRole('button', { name: /^Needs review/ }))
    expect(
      await screen.findByText(
        'Looking for matching releases… 1 of 500 Discogs entries checked.',
      ),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Cancel request' }))
    await user.click(screen.getByRole('button', { name: /^Unmatched/ }))
    expect(loadedPages()).toEqual([1, 2])

    vi.mocked(labelDiscogsApi.page).mockRejectedValue(new Error('private'))
    await user.click(screen.getByRole('button', { name: 'Load more releases' }))
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(loadedPages()).toEqual([1, 2, 2])
  })

  it('does not request pages while the collector types a search', async () => {
    servePages(5, {})
    const user = await open()
    await user.type(screen.getByRole('searchbox'), 'missing')
    expect(
      screen.getByText('No loaded releases match these filters.'),
    ).toBeVisible()
    expect(loadedPages()).toEqual([1])
  })

  it('keeps Undo and the newly loaded rows after the last row is settled', async () => {
    servePages(3, { 1: ['exact', 'possible'], 2: ['unmatched'] })
    vi.mocked(labelDiscogsApi.addNumber).mockResolvedValue({
      changed: true,
      catalogNumbers: ['XYZ1', 'ABC1'],
    })
    vi.mocked(labelDiscogsApi.undoNumber).mockResolvedValue({
      changed: true,
      catalogNumbers: ['XYZ1'],
    })
    const user = await open('Needs review')
    await user.click(
      screen.getByRole('button', { name: /^It is the same release/ }),
    )
    expect(
      await screen.findByRole('link', { name: 'unmatched 2' }),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(
      await screen.findByRole('link', { name: 'possible 1' }),
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'unmatched 2' })).toBeVisible()
    expect(loadedPages()).toEqual([1, 2])
  })
})
