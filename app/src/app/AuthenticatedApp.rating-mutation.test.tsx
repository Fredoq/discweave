import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { use } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthenticatedApp } from './AuthenticatedApp'
import { renderWorkspace } from './renderWorkspace'
import {
  deleteRating,
  emptyCatalogState,
  fetchRatingAverages,
  loadCatalog,
  upsertRating,
  type CatalogState,
  type RatingAverage,
} from '../features/catalog/catalogApi'
import { RatingAveragesContext } from '../features/ratings/ratingAverages'
import { releaseRecords } from '../features/releases/releasesData'

vi.mock('./renderWorkspace', () => ({
  manualEntryRoutes: new Set(['/releases']),
  renderWorkspace: vi.fn(() => null),
}))
vi.mock('../features/catalog/catalogApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../features/catalog/catalogApi')>()),
  getInitialCatalogStateForTests: () => null,
  loadCatalog: vi.fn(),
  upsertRating: vi.fn(),
  deleteRating: vi.fn(),
  fetchRatingAverages: vi.fn(),
}))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  window.history.replaceState({}, '', '/')
})

const release = { ...releaseRecords[0], id: 'release-1', ratings: [] }
const loaded: CatalogState = {
  ...emptyCatalogState,
  releases: [release],
  ratings: [],
}
const average: RatingAverage = {
  targetType: 'release',
  targetId: 'release-1',
  criterionId: 'overall',
  average: 4,
  ratedTrackCount: 1,
  trackCount: 1,
}

function ShownAverages() {
  const { ratingAverages = [] } = use(RatingAveragesContext)
  return ratingAverages.map((item) => (
    <p key={item.criterionId}>average {item.average}</p>
  ))
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

const workspace = () => vi.mocked(renderWorkspace).mock.calls.at(-1)![5]
const shownValue = () => workspace().releases[0].ratings?.[0]?.value
const perform = (action: () => void) =>
  act(async () => {
    action()
    await Promise.resolve()
  })
const rate = (value: number) =>
  perform(() =>
    workspace().onRateTarget('release', 'release-1', 'overall', value),
  )

async function setup() {
  window.history.replaceState({}, '', '/releases')
  vi.mocked(loadCatalog).mockResolvedValueOnce(loaded)
  vi.mocked(fetchRatingAverages).mockResolvedValue([average])
  render(
    <AuthenticatedApp
      sessionEmail="test@example.com"
      sessionRole="Admin"
      sessionError={null}
      onLogout={vi.fn()}
      logoutPending={false}
    />,
  )
  await waitFor(() => expect(workspace().releases).toHaveLength(1))
}

it('shows a rating before it is saved and does not load the catalog again', async () => {
  await setup()
  const save = deferred()
  vi.mocked(upsertRating).mockReturnValueOnce(save.promise)
  await rate(3)
  expect(shownValue()).toBe(3)
  expect(workspace().ratings).toHaveLength(1)

  await perform(() => save.resolve())
  expect(fetchRatingAverages).toHaveBeenCalledTimes(1)
  expect(loadCatalog).toHaveBeenCalledTimes(1)

  await perform(() => {
    workspace().onDeleteRating('release', 'release-1', 'overall')
  })
  expect(deleteRating).toHaveBeenCalledTimes(1)
  expect(shownValue()).toBeUndefined()
})

it('sends quick clicks in order and returns to the last saved rating on failure', async () => {
  await setup()
  const first = deferred()
  const second = deferred()
  vi.mocked(upsertRating)
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
  await rate(2)
  await rate(5)
  expect(shownValue()).toBe(5)
  expect(upsertRating).toHaveBeenCalledTimes(1)

  await perform(() => first.resolve())
  expect(upsertRating).toHaveBeenCalledTimes(2)
  expect(shownValue()).toBe(5)
  await perform(() => second.reject(new Error('Write unavailable')))
  expect(shownValue()).toBe(2)
})

it('keeps a rating and averages changed while an older catalog snapshot is loading', async () => {
  await setup()
  const reload = deferred<CatalogState>()
  vi.mocked(renderWorkspace).mockImplementation(() => <ShownAverages />)
  vi.mocked(loadCatalog).mockReturnValueOnce(reload.promise)
  vi.mocked(upsertRating).mockResolvedValue()
  await perform(() => workspace().onCatalogChanged())
  await rate(4)
  await perform(() => reload.resolve(loaded))
  expect(loadCatalog).toHaveBeenCalledTimes(2)
  expect(shownValue()).toBe(4)
  expect(screen.getByText('average 4')).toBeInTheDocument()
})
