import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LabelDiscogsCatalog } from './LabelDiscogsCatalog'
import { labelDiscogsApi, type LabelDiscogsRelease } from './labelDiscogsApi'

vi.mock('./labelDiscogsApi', () => ({
  labelDiscogsApi: {
    preferences: vi.fn(),
    page: vi.fn(),
    addNumber: vi.fn(),
    undoNumber: vi.fn(),
    confirmMatch: vi.fn(),
    undoMatch: vi.fn(),
  },
}))

const album = {
  releaseId: 'album',
  title: 'Transistor Rhythm',
  inCollection: true,
  wanted: false,
  catalogNumbers: ['50WEAPONS06'],
}
const row: LabelDiscogsRelease = {
  externalId: '1',
  catalogNumber: '50WCD06',
  artist: 'Addison Groove',
  title: 'Transistor Rhythm',
  year: 2012,
  format: 'CD, Album',
  matchKind: 'otherNumber',
  matches: [album],
}
const addButton = {
  name: 'Add number to release Transistor Rhythm (50WEAPONS06): 50WCD06',
}

async function open(
  items: LabelDiscogsRelease[],
  status = 'Same release, other number',
) {
  vi.mocked(labelDiscogsApi.page).mockResolvedValue({
    discogsLabelId: '398551',
    discogsLabelName: '50Weapons',
    page: 1,
    pages: 1,
    pageSize: 100,
    total: items.length,
    items,
  })
  const onCatalogChanged = vi.fn()
  render(
    <LabelDiscogsCatalog
      labelId="label-1"
      labelName="50Weapons"
      onNavigate={() => true}
      onCatalogChanged={onCatalogChanged}
    />,
  )
  await screen.findAllByText(status)
  return { user: userEvent.setup(), onCatalogChanged }
}

beforeEach(() => {
  vi.mocked(labelDiscogsApi.preferences).mockResolvedValue({
    discogsLabelId: '398551',
    discogsLabelName: '50Weapons',
    prefixes: [],
  })
  vi.mocked(labelDiscogsApi.addNumber).mockResolvedValue({
    changed: true,
    catalogNumbers: ['50WEAPONS06', '50WCD06'],
  })
  vi.mocked(labelDiscogsApi.undoNumber).mockResolvedValue({
    changed: true,
    catalogNumbers: ['50WEAPONS06'],
  })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('Catalog number offer', () => {
  it('adds the Discogs number to the recorded release and undoes it', async () => {
    const { user, onCatalogChanged } = await open([row])
    expect(screen.getByText('In collection · 50WEAPONS06')).toBeVisible()
    await user.click(screen.getByRole('button', addButton))
    expect(await screen.findByText('Catalog number match')).toBeVisible()
    expect(labelDiscogsApi.addNumber).toHaveBeenCalledWith(
      'label-1',
      'album',
      '50WCD06',
      expect.any(AbortSignal),
    )
    expect(
      screen.getByText('In collection · 50WEAPONS06, 50WCD06'),
    ).toBeVisible()
    expect(
      screen.getByRole('button', {
        name: 'Add as separate release Transistor Rhythm',
      }),
    ).toBeVisible()
    expect(onCatalogChanged).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('button', addButton)).toBeVisible()
    expect(
      screen.getByText('50WCD06 removed from Transistor Rhythm.'),
    ).toBeVisible()
    expect(onCatalogChanged).toHaveBeenCalledTimes(2)
    expect(labelDiscogsApi.page).toHaveBeenCalledTimes(1)
  })

  it('settles a possible match by adding the number and undoes it', async () => {
    const { user } = await open(
      [{ ...row, title: 'Transistor Rhythm EP', matchKind: 'possible' }],
      'Possible match',
    )
    const same = {
      name: 'It is the same release Transistor Rhythm (50WEAPONS06): 50WCD06',
    }
    await user.click(screen.getByRole('button', same))
    expect(await screen.findByText('Catalog number match')).toBeVisible()
    expect(labelDiscogsApi.addNumber).toHaveBeenCalledWith(
      'label-1',
      'album',
      '50WCD06',
      expect.any(AbortSignal),
    )
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('button', same)).toBeVisible()
  })

  it('confirms a match whose number is already recorded and undoes it', async () => {
    const { user, onCatalogChanged } = await open(
      [
        {
          ...row,
          title: 'The Remixes',
          matchKind: 'possible',
          matches: [{ ...album, catalogNumbers: ['50 WCD #06'] }],
        },
      ],
      'Possible match',
    )
    const same = {
      name: 'It is the same release Transistor Rhythm (50 WCD #06): 50WCD06',
    }
    await user.click(screen.getByRole('button', same))
    expect(await screen.findByText('Catalog number match')).toBeVisible()
    expect(screen.getByText(/matched to/)).toBeVisible()
    expect(labelDiscogsApi.confirmMatch).toHaveBeenCalledWith(
      'label-1',
      'album',
      '1',
      expect.any(AbortSignal),
    )
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('button', same)).toBeVisible()
    expect(labelDiscogsApi.undoMatch).toHaveBeenCalledWith(
      'label-1',
      'album',
      '1',
      expect.any(AbortSignal),
    )
    expect(labelDiscogsApi.addNumber).not.toHaveBeenCalled()
    expect(onCatalogChanged).not.toHaveBeenCalled()
  })

  it('offers each release when several share the artist and title', async () => {
    const single = {
      ...album,
      releaseId: 'single',
      catalogNumbers: ['50WEAPONS16'],
    }
    const { user } = await open([
      { ...row, matches: [album, single] },
      { ...row, externalId: '2', catalogNumber: '50WLP06' },
    ])
    await user.click(
      screen.getByRole('button', {
        name: 'Add number to release Transistor Rhythm (50WEAPONS16): 50WCD06',
      }),
    )
    expect(labelDiscogsApi.addNumber).toHaveBeenCalledWith(
      'label-1',
      'single',
      '50WCD06',
      expect.any(AbortSignal),
    )
    const [first, second] = screen.getAllByRole('row').slice(1)
    expect(await within(first).findByText('Catalog number match')).toBeVisible()
    expect(
      within(first).getAllByRole('link', { name: 'Transistor Rhythm' }),
    ).toHaveLength(2)
    expect(within(second).getByText('Same release, other number')).toBeVisible()
  })

  it('does not offer to undo a number that was already recorded', async () => {
    vi.mocked(labelDiscogsApi.addNumber).mockResolvedValue({
      changed: false,
      catalogNumbers: ['50WEAPONS06', '50WCD06'],
    })
    const { user } = await open([row])
    await user.click(screen.getByRole('button', addButton))
    expect(
      await screen.findByText('50WCD06 is already on Transistor Rhythm.'),
    ).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Undo' }),
    ).not.toBeInTheDocument()
  })

  it('keeps the offer when the number could not be saved', async () => {
    vi.mocked(labelDiscogsApi.addNumber).mockRejectedValue(new Error('private'))
    const { user, onCatalogChanged } = await open([row])
    await user.click(screen.getByRole('button', addButton))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The catalog number was not added.',
    )
    expect(screen.getByRole('button', addButton)).toBeEnabled()
    expect(onCatalogChanged).not.toHaveBeenCalled()
  })

  it('says how to remove a number when undo fails', async () => {
    vi.mocked(labelDiscogsApi.undoNumber).mockRejectedValue(
      new Error('private'),
    )
    const { user } = await open([row])
    await user.click(screen.getByRole('button', addButton))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You can remove it by editing the release.',
    )
    expect(screen.getByText('Catalog number match')).toBeVisible()
  })
})
