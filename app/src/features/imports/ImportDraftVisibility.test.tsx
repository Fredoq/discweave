import { describe, expect, it, vi } from 'vitest'
import * as h from '../../test/appTestHarness'
import type { ReleaseImportDraft } from '../catalog/catalogApi'
import { DraftsTable } from './ImportReviewPanels'

h.setupAppTestHooks()

function draft(
  id: string,
  status: ReleaseImportDraft['status'],
): ReleaseImportDraft {
  return {
    id,
    status,
    title: id,
    sourceKind: 'localFiles',
    sourcePath: `/example/${id}`,
    relativePath: id,
    type: 'album',
    isVariousArtists: false,
    notOnLabel: true,
    artistNames: [],
    selectedArtistIds: [],
    artistSuggestions: [],
    genres: [],
    tags: [],
    issues: [],
    tracks: [],
  }
}

const drafts = [
  draft('Ready album', 'ready'),
  draft('Review album', 'needsReview'),
  draft('Done album', 'confirmed'),
  draft('Skipped album', 'skipped'),
]

function statusFilter() {
  return h.screen.getByRole('combobox', { name: 'Draft status' })
}

describe('import draft visibility', () => {
  it('shows only ready and needs-review drafts by default', () => {
    h.render(
      <DraftsTable drafts={drafts} selectedDraftId="" onSelect={vi.fn()} />,
    )
    expect(statusFilter()).toHaveValue('toDo')
    expect(h.screen.getByRole('option', { name: 'To do (2)' })).toBeVisible()
    expect(h.screen.getByRole('option', { name: 'Skipped (1)' })).toBeVisible()
    expect(
      h.screen.getByRole('option', { name: 'Confirmed (1)' }),
    ).toBeVisible()
    expect(
      h.screen.getByRole('option', { name: 'All drafts (4)' }),
    ).toBeVisible()
    expect(h.screen.getByText('2 shown · 4 total')).toBeVisible()
    expect(h.screen.getByRole('button', { name: /Ready album/ })).toBeVisible()
    expect(h.screen.getByRole('button', { name: /Review album/ })).toBeVisible()
    expect(
      h.screen.queryByRole('button', { name: /Done album/ }),
    ).not.toBeInTheDocument()
    expect(
      h.screen.queryByRole('button', { name: /Skipped album/ }),
    ).not.toBeInTheDocument()
  })

  it('reveals skipped, confirmed and all drafts through the status filter', async () => {
    const onSelect = vi.fn()
    const user = h.userEvent.setup()
    h.render(
      <DraftsTable drafts={drafts} selectedDraftId="" onSelect={onSelect} />,
    )
    await user.selectOptions(statusFilter(), 'skipped')
    expect(h.screen.getByText('1 shown · 4 total')).toBeVisible()
    expect(
      h.screen.getByRole('button', { name: /Skipped album/ }),
    ).toBeVisible()
    await user.selectOptions(statusFilter(), 'confirmed')
    await user.click(h.screen.getByRole('button', { name: /Done album/ }))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('Done album')
    await user.selectOptions(statusFilter(), 'all')
    expect(h.screen.getByText('4 shown · 4 total')).toBeVisible()
    expect(drafts[2].status).toBe('confirmed')
  })

  it('explains the empty state while retaining a selected hidden editor', () => {
    const onSelect = vi.fn()
    h.render(
      <DraftsTable
        drafts={[drafts[2]]}
        selectedDraftId="Done album"
        onSelect={onSelect}
      />,
    )
    expect(h.screen.getByText(/No releases left to review/)).toBeVisible()
    expect(
      h.screen.getByText(/selected confirmed release remains open/),
    ).toBeVisible()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('removes a newly confirmed or skipped row without resetting the chosen filter', async () => {
    const user = h.userEvent.setup()
    const onSelect = vi.fn()
    const view = h.render(
      <DraftsTable
        drafts={[drafts[0]]}
        selectedDraftId="Ready album"
        onSelect={onSelect}
      />,
    )
    view.rerender(
      <DraftsTable
        drafts={[draft('Ready album', 'skipped')]}
        selectedDraftId="Ready album"
        onSelect={onSelect}
      />,
    )
    expect(
      h.screen.queryByRole('button', { name: /Ready album/ }),
    ).not.toBeInTheDocument()
    expect(
      h.screen.getByText(/selected skipped release remains open/),
    ).toBeVisible()
    await user.selectOptions(statusFilter(), 'all')
    view.rerender(
      <DraftsTable
        drafts={[draft('Ready album', 'confirmed'), drafts[2]]}
        selectedDraftId="Ready album"
        onSelect={onSelect}
      />,
    )
    expect(statusFilter()).toHaveValue('all')
    expect(h.screen.getByRole('button', { name: /Ready album/ })).toBeVisible()
    expect(h.screen.getByRole('button', { name: /Done album/ })).toBeVisible()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('resets the filter for another session and handles an empty session', async () => {
    const user = h.userEvent.setup()
    const view = h.render(
      <DraftsTable
        key="session-a"
        drafts={drafts}
        selectedDraftId=""
        onSelect={vi.fn()}
      />,
    )
    await user.selectOptions(statusFilter(), 'confirmed')
    view.rerender(
      <DraftsTable
        key="session-b"
        drafts={drafts}
        selectedDraftId=""
        onSelect={vi.fn()}
      />,
    )
    expect(statusFilter()).toHaveValue('toDo')
    view.rerender(
      <DraftsTable
        key="empty"
        drafts={[]}
        selectedDraftId=""
        onSelect={vi.fn()}
      />,
    )
    expect(
      h.screen.getByText('No release drafts in this session.'),
    ).toBeVisible()
    expect(h.screen.getByText('0 shown · 0 total')).toBeVisible()
  })
})
