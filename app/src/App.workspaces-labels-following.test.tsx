import { describe, expect, it } from 'vitest'
import * as h from './test/appTestHarness'

h.setupAppTestHooks()

const labels = [
  { id: 'accidental', name: 'Accidental' },
  { id: 'hessle', name: 'Hessle Audio' },
  { id: 'fifty', name: '50Weapons' },
]

function renderLabels(
  followed: Response,
  save: () => Response = () => h.jsonResponse({}),
) {
  const saves: { url: string; body: unknown }[] = []
  let nextFollowed = followed
  h.vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/labels/followed') {
      const response = nextFollowed
      nextFollowed = h.jsonResponse({ labelIds: ['fifty'] })
      return Promise.resolve(response)
    }
    if (url.endsWith('/following')) {
      saves.push({ url, body: JSON.parse(init?.body as string) })
      return Promise.resolve(save())
    }
    return Promise.resolve(h.jsonResponse({}, 404))
  })
  window.history.pushState({}, '', '/labels')
  h.seedCatalogForTests({
    artists: [],
    labels,
    releases: [],
    tracks: [],
    ownedItems: [],
    relations: [],
    playlists: [],
  })
  h.render(<h.App />)
  return { saves, user: h.userEvent.setup() }
}

function labelNames(list: HTMLElement) {
  return h
    .within(list)
    .getAllByRole('button', { name: /releases$/ })
    .map((button) => button.firstChild?.textContent)
}

const following = () => h.screen.queryByRole('list', { name: /^Following/ })

describe('Followed labels', () => {
  it('lists followed labels first, apart from the others', async () => {
    renderLabels(h.jsonResponse({ labelIds: ['fifty'] }))

    const group = await h.screen.findByRole('list', { name: 'Following 1' })
    expect(labelNames(group)).toEqual(['50Weapons'])
    expect(
      labelNames(h.screen.getByRole('list', { name: 'All other labels 2' })),
    ).toEqual(['Accidental', 'Hessle Audio'])
  })

  it('follows from the list and unfollows from the label page', async () => {
    const { saves, user } = renderLabels(h.jsonResponse({ labelIds: [] }))

    const star = await h.screen.findByRole('button', {
      name: 'Follow Hessle Audio',
    })
    expect(following()).not.toBeInTheDocument()
    await user.click(star)

    expect(labelNames(following()!)).toEqual(['Hessle Audio'])
    expect(
      h.screen.getByRole('button', { name: 'Follow Hessle Audio' }),
    ).toHaveFocus()
    // Following another label does not switch the open one.
    expect(
      h.screen.getByRole('complementary', { name: 'Accidental' }),
    ).toBeInTheDocument()

    await user.click(h.screen.getByRole('button', { name: /^Hessle Audio/ }))
    await user.click(
      h.screen.getByRole('button', { name: 'Follow label', pressed: true }),
    )

    expect(following()).not.toBeInTheDocument()
    expect(saves).toEqual([
      { url: '/api/labels/hessle/following', body: { isFollowed: true } },
      { url: '/api/labels/hessle/following', body: { isFollowed: false } },
    ])
  })

  it('keeps the groups while searching', async () => {
    const { user } = renderLabels(
      h.jsonResponse({ labelIds: ['fifty', 'hessle'] }),
    )
    await h.screen.findByRole('list', { name: 'Following 2' })

    await user.type(h.screen.getByLabelText('Search labels'), 'hessle')

    expect(labelNames(following()!)).toEqual(['Hessle Audio'])
    expect(
      h.screen.queryByRole('list', { name: /^All other labels/ }),
    ).not.toBeInTheDocument()
  })

  it('undoes a change that was not saved', async () => {
    const { user } = renderLabels(h.jsonResponse({ labelIds: [] }), () =>
      h.jsonResponse({}, 503),
    )

    await user.click(
      await h.screen.findByRole('button', { name: 'Follow 50Weapons' }),
    )

    expect(await h.screen.findByRole('alert')).toHaveTextContent(
      'The change was not saved. Try again.',
    )
    expect(following()).not.toBeInTheDocument()
  })

  it('offers a retry when followed labels cannot be loaded', async () => {
    const { user } = renderLabels(h.jsonResponse({}, 503))

    const alert = await h.screen.findByRole('alert')
    expect(
      h.screen.queryByRole('button', { name: /^Follow/ }),
    ).not.toBeInTheDocument()
    await user.click(h.within(alert).getByRole('button', { name: 'Retry' }))

    expect(
      await h.screen.findByRole('list', { name: 'Following 1' }),
    ).toBeInTheDocument()
    expect(h.screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
