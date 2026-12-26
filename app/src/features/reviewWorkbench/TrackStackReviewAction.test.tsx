import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { TrackDto } from '../catalog/api/catalogTypes'
import { ReviewWorkbenchTable } from './ReviewWorkbenchTable'
import type {
  ReviewWorkbenchItem,
  ReviewWorkbenchStackReview,
} from './reviewWorkbenchApi'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const relationTypes = [
  { code: 'remixOf', name: 'Remix of' },
  { code: 'versionOf', name: 'Version of' },
]

function stackTrack(
  trackId: string,
  root: Partial<
    NonNullable<ReviewWorkbenchStackReview['tracks'][number]['root']>
  > = {},
  canJoinStack = true,
) {
  return {
    trackId,
    canJoinStack,
    root: {
      trackId,
      title: 'Collider',
      isOriginal: false,
      hasMembers: false,
      ...root,
    },
  }
}

function item(
  stackReview: ReviewWorkbenchStackReview | null,
  subtype = 'remixWithoutStack',
): ReviewWorkbenchItem {
  return {
    stableKey: 'collider',
    category:
      subtype === 'duplicateTracks' ? 'duplicateCandidates' : 'relationGaps',
    subtype,
    focus: 'actionable',
    title: 'Collider issue',
    state: 'open',
    reason: 'detected',
    sourceDetector: 'trackRelationRules',
    targets: ['remix', 'original'].map((id) => ({
      kind: 'track',
      id,
      title: 'Collider',
    })),
    stackReview,
  }
}

const suggestion: ReviewWorkbenchStackReview = {
  sourceTrackId: 'remix',
  suggestedRelationTypeCode: 'remixOf',
  suggestedOriginalTrackId: 'original',
  relationTypes,
  tracks: [stackTrack('remix'), stackTrack('original')],
}

function setup(review: ReviewWorkbenchItem, saveStatus = 201) {
  const saved: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        saved.push([input, JSON.parse(init.body as string)])
        return Promise.resolve(
          new Response(
            JSON.stringify(
              saveStatus < 400
                ? { id: 'relation' }
                : { code: 'track_relation.stack_cycle', message: 'Cycle' },
            ),
            { status: saveStatus },
          ),
        )
      }
      const track: Partial<TrackDto> = {
        id: input.split('/').at(-1)!,
        title: 'Collider',
        genres: [],
        tags: [],
        credits: [],
      }
      return Promise.resolve(new Response(JSON.stringify(track)))
    }),
  )
  const onChanged = vi.fn()
  render(
    <ReviewWorkbenchTable
      items={[review]}
      pendingStableKey={null}
      onChanged={onChanged}
      onOpenTarget={vi.fn()}
      onUpdateState={vi.fn()}
    />,
  )
  return { onChanged, saved, user: userEvent.setup() }
}

it('creates a stack from a remix suggestion only after confirmation', async () => {
  const { onChanged, saved, user } = setup(item(suggestion))
  await user.click(
    screen.getByRole('button', { name: 'Create stack Collider issue' }),
  )
  const dialog = within(screen.getByRole('dialog', { name: 'Create stack' }))
  await dialog.findByRole('article', { name: 'Remix: Collider' })
  expect(
    dialog.getByRole('article', { name: 'Original: Collider' }),
  ).toBeInTheDocument()
  expect(dialog.getByRole('radio', { name: 'Remix' })).toBeChecked()
  expect(saved).toEqual([])

  await user.click(dialog.getByRole('button', { name: 'Create stack' }))
  expect(saved).toEqual([
    [
      '/api/track-relations/stack',
      {
        sourceTrackId: 'remix',
        targetTrackId: 'original',
        type: 'remixOf',
        markTargetAsOriginal: true,
      },
    ],
  ])
  expect(onChanged).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('adds to the root of the stack that holds the original', async () => {
  const { saved, user } = setup(
    item({
      ...suggestion,
      tracks: [
        stackTrack('remix'),
        stackTrack(
          'original',
          {
            trackId: 'root',
            title: 'First Recording',
            isOriginal: true,
            hasMembers: true,
          },
          false,
        ),
      ],
    }),
  )
  await user.click(
    screen.getByRole('button', { name: 'Add to stack Collider issue' }),
  )
  expect(
    await screen.findByText(/Already in the stack of “First Recording”/),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Add to stack' }))
  expect(saved).toEqual([
    [
      '/api/track-relations/stack',
      expect.objectContaining({
        targetTrackId: 'root',
        markTargetAsOriginal: false,
      }),
    ],
  ])
})

it('requires a choice when several originals are possible', async () => {
  const { user } = setup(
    item({
      ...suggestion,
      suggestedOriginalTrackId: null,
      tracks: [...suggestion.tracks, stackTrack('second')],
    }),
  )
  await user.click(
    screen.getByRole('button', { name: 'Create stack Collider issue' }),
  )
  const confirm = await screen.findByRole('button', { name: 'Create stack' })
  expect(confirm).toBeDisabled()
  await user.click(screen.getByRole('radio', { name: 'Use original 2' }))
  expect(confirm).toBeEnabled()
})

it('asks to refresh when the server rejects a stale suggestion', async () => {
  const { onChanged, user } = setup(item(suggestion), 409)
  await user.click(
    screen.getByRole('button', { name: 'Create stack Collider issue' }),
  )
  await user.click(await screen.findByRole('button', { name: 'Create stack' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The collection changed since this review',
  )
  expect(onChanged).not.toHaveBeenCalled()
  await user.click(
    screen.getByRole('button', { name: 'Close and refresh queue' }),
  )
  expect(onChanged).toHaveBeenCalledOnce()
})

it('moves a version with its own stack after showing its members', async () => {
  const { onChanged, saved, user } = setup(
    item({
      ...suggestion,
      suggestedRelationTypeCode: 'versionOf',
      sourceMembers: [
        {
          trackId: 'member',
          title: 'Collider',
          relationTypeCode: 'remixOf',
          remixers: 'Pangaea',
        },
        { trackId: 'edit', title: 'Collider (Edit)', relationTypeCode: 'x' },
      ],
      tracks: [
        stackTrack('remix', { isOriginal: true, hasMembers: true }, false),
        stackTrack('original'),
      ],
    }),
  )
  await user.click(
    screen.getByRole('button', { name: 'Add to stack Collider issue' }),
  )
  const members = await screen.findByRole('list', {
    name: /These records move with it/,
  })
  expect(
    within(members)
      .getAllByRole('listitem')
      .map((member) => member.textContent),
  ).toEqual(['Collider · Remix by Pangaea', 'Collider (Edit) · x'])
  expect(
    screen.getByText(/together with 2 records from its own stack/),
  ).toBeInTheDocument()
  expect(saved).toEqual([])

  await user.click(screen.getByRole('button', { name: 'Add to stack' }))
  expect(saved).toEqual([
    [
      '/api/track-relations/stack/move',
      {
        sourceTrackId: 'remix',
        targetTrackId: 'original',
        type: 'versionOf',
        markTargetAsOriginal: true,
        memberTrackIds: ['member', 'edit'],
      },
    ],
  ])
  expect(onChanged).toHaveBeenCalledOnce()
})

it('offers Dismiss as the only way to close an issue by hand', () => {
  setup(item(null))
  expect(
    screen.getByRole('button', { name: 'Dismiss Collider issue' }),
  ).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: /Resolve/ }),
  ).not.toBeInTheDocument()
})

it('keeps the target action when no stack can be offered', () => {
  setup(item(null))
  expect(
    screen.getByRole('button', { name: 'Open target Collider issue' }),
  ).toBeInTheDocument()
})

it('moves a compared duplicate into a stack as a different version', async () => {
  const { onChanged, saved, user } = setup(
    item(
      {
        relationTypes,
        tracks: [
          stackTrack('remix'),
          stackTrack('original', { isOriginal: true, hasMembers: true }, false),
        ],
      },
      'duplicateTracks',
    ),
  )
  await user.click(
    screen.getByRole('button', { name: 'Compare records Collider issue' }),
  )
  await user.click(
    await screen.findByRole('button', {
      name: 'Record 1 is a different version',
    }),
  )
  expect(
    screen.getByRole('dialog', { name: 'Add a different version to a stack' }),
  ).toBeInTheDocument()
  const confirm = screen.getByRole('button', { name: 'Add to stack' })
  expect(confirm).toBeDisabled()

  await user.click(screen.getByRole('button', { name: 'Back to comparison' }))
  // The root of a stack with members cannot join another stack.
  expect(
    screen.queryByRole('button', { name: 'Record 2 is a different version' }),
  ).not.toBeInTheDocument()

  await user.click(
    screen.getByRole('button', { name: 'Record 1 is a different version' }),
  )
  await user.click(screen.getByRole('radio', { name: 'Version' }))
  await user.click(screen.getByRole('button', { name: 'Add to stack' }))
  expect(saved).toEqual([
    [
      '/api/track-relations/stack',
      {
        sourceTrackId: 'remix',
        targetTrackId: 'original',
        type: 'versionOf',
        markTargetAsOriginal: false,
      },
    ],
  ])
  expect(onChanged).toHaveBeenCalledOnce()
})
