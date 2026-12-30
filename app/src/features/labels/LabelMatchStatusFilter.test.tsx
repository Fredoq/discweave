import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LabelDiscogsCatalog } from './LabelDiscogsCatalog'
import { labelDiscogsApi, type LabelDiscogsRelease } from './labelDiscogsApi'

vi.mock('./labelDiscogsApi', () => ({
  labelDiscogsApi: {
    preferences: vi.fn(),
    search: vi.fn(),
    save: vi.fn(),
    page: vi.fn(),
  },
}))

const item = (
  catalogNumber: string,
  title: string,
  matchKind: LabelDiscogsRelease['matchKind'],
): LabelDiscogsRelease => ({
  externalId: title,
  catalogNumber,
  artist: 'Shed',
  title,
  year: 2012,
  format: 'LP',
  matchKind,
  matches: [],
})

beforeEach(() => {
  vi.mocked(labelDiscogsApi.preferences).mockResolvedValue({
    discogsLabelId: '398551',
    discogsLabelName: '50Weapons',
    prefixes: ['50WEAPONS'],
  })
  vi.mocked(labelDiscogsApi.page).mockResolvedValue({
    discogsLabelId: '398551',
    discogsLabelName: '50Weapons',
    page: 1,
    pages: 1,
    pageSize: 100,
    total: 6,
    items: [
      item('50WEAPONS001', 'Exact', 'exact'),
      item('50WEAPONS002', 'Numbered', 'catalogNumber'),
      item('50WEAPONS003', 'Renumbered', 'otherNumber'),
      item('50WEAPONS004', 'Unknown', 'unmatched'),
      item('50WEAPONS005DGTL', 'Similar', 'possible'),
      item('GROOVE 141', 'Elsewhere', 'unmatched'),
    ],
  })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  window.sessionStorage.clear()
})

function open(labelId = 'label-1') {
  return render(
    <LabelDiscogsCatalog
      labelId={labelId}
      labelName="50Weapons"
      onNavigate={() => true}
    />,
  )
}
const pill = (name: string) => screen.findByRole('button', { name })
const titles = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelector('a')?.textContent)

describe('Match status filter', () => {
  it('narrows the selected prefixes to entries that need review', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await pill('Needs review (3)'))
    expect(titles()).toEqual(['Renumbered', 'Unknown', 'Similar'])

    await user.click(await pill('Show other prefixes'))
    expect(await pill('Needs review (4)')).toBeTruthy()
    expect(titles()).toEqual(['Renumbered', 'Unknown', 'Similar', 'Elsewhere'])
  })

  it('shows one status at a time and combines it with search', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await pill('Catalog number match (1)'))
    expect(titles()).toEqual(['Numbered'])
    await user.type(screen.getByRole('searchbox'), 'exact')
    expect(await pill('Catalog number match (0)')).toBeTruthy()
    expect(
      screen.getByText('No releases in this catalog match these filters.'),
    ).toBeTruthy()
    await user.click(await pill('All (1)'))
    expect(titles()).toEqual(['Exact'])
  })

  it('keeps the choice when the same label is opened again', async () => {
    const user = userEvent.setup()
    const view = open()
    await user.click(await pill('Unmatched (1)'))
    view.unmount()

    const again = open()
    await pill('Unmatched (1)')
    expect(titles()).toEqual(['Unknown'])
    again.unmount()

    open('label-2')
    await pill('All (5)')
    expect(titles()).toHaveLength(5)
  })
})
