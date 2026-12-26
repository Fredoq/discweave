import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { DuplicateTrackMerge } from './DuplicateTrackMerge'

const record = (id: string) => ({ id, title: 'Fire', genres: [], tags: [] })
const overall = {
  criterionId: 'overall',
  criterionName: 'Overall',
  options: [
    { value: 4, isStandout: false, trackIds: ['keeper'] },
    { value: 5, isStandout: true, trackIds: ['first', 'second'] },
  ],
}
const unratedKeeper = {
  criterionId: 'energy',
  criterionName: 'Energy',
  options: [
    { value: 2, isStandout: false, trackIds: ['first'] },
    { value: 3, isStandout: false, trackIds: ['second'] },
  ],
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function setup(ratingChoices: unknown) {
  const selection = {
    keeperTrackId: 'keeper',
    duplicateTrackIds: ['first', 'second'],
  }
  const fetch = vi
    .fn<(input: string, init: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ...selection,
          records: ['keeper', 'first', 'second'].map(record),
          previewToken: 'snapshot',
          metadataPolicy: 'keepKeeper',
          canMerge: true,
          conflicts: [],
          ratingChoices,
          counts: { ratings: 3 },
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          keeperTrackId: 'keeper',
          mergedTrackIds: ['first', 'second'],
        }),
      ),
    )
  vi.stubGlobal('fetch', fetch)
  const onMerged = vi.fn()
  render(
    <DuplicateTrackMerge
      selection={selection}
      recordLabel={(id) => `Record ${id}`}
      onPreviewRecords={vi.fn()}
      onBusy={vi.fn()}
      onMerged={onMerged}
      onUncertain={vi.fn()}
    />,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Preview merge' }))
  return { fetch, onMerged, user }
}

const mergeButton = () =>
  screen.getByRole('button', { name: 'Merge selected duplicates' })
const sentRatings = (fetch: Awaited<ReturnType<typeof setup>>['fetch']) =>
  (
    JSON.parse(fetch.mock.lastCall![1].body as string) as {
      ratingSelections: unknown
    }
  ).ratingSelections

it('keeps the rating of the kept record unless another one is chosen', async () => {
  const { fetch, onMerged, user } = await setup([overall])
  const group = await screen.findByRole('group', { name: 'Overall' })
  expect(
    within(group).getByRole('radio', { name: '4 of 5 Record keeper (kept)' }),
  ).toBeChecked()
  await user.click(screen.getByRole('checkbox'))
  await user.click(mergeButton())
  expect(sentRatings(fetch)).toEqual([
    { criterionId: 'overall', trackId: 'keeper' },
  ])
  expect(onMerged).toHaveBeenCalledOnce()
})

it('merges with the rating chosen from a duplicate', async () => {
  const { fetch, user } = await setup([overall])
  await user.click(
    await screen.findByRole('radio', {
      name: '5 of 5, standout Record first, Record second',
    }),
  )
  await user.click(screen.getByRole('checkbox'))
  await user.click(mergeButton())
  expect(sentRatings(fetch)).toEqual([
    { criterionId: 'overall', trackId: 'first' },
  ])
})

it('requires a choice when the kept record is unrated and duplicates differ', async () => {
  const { fetch, user } = await setup([unratedKeeper])
  await user.click(await screen.findByRole('checkbox'))
  expect(mergeButton()).toBeDisabled()
  await user.click(screen.getByRole('radio', { name: '3 of 5 Record second' }))
  await user.click(mergeButton())
  expect(sentRatings(fetch)).toEqual([
    { criterionId: 'energy', trackId: 'second' },
  ])
})

it('shows no rating choice when the ratings agree', async () => {
  await setup([])
  expect(await screen.findByRole('checkbox')).toBeInTheDocument()
  expect(screen.queryByRole('radio')).not.toBeInTheDocument()
})

it.each([
  undefined,
  [null],
  [{ ...overall, options: [overall.options[0]] }],
  [{ ...overall, options: [overall.options[0], null] }],
  [
    {
      ...overall,
      options: [overall.options[0], { ...overall.options[1], trackIds: ['x'] }],
    },
  ],
])('rejects unusable rating choices (%j)', async (choices) => {
  await setup(choices)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'could not be loaded',
  )
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
})
