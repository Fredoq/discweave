import type { ReleaseImportDraft } from '../catalog/catalogApi'

export type DraftStatusFilter = 'toDo' | 'skipped' | 'confirmed' | 'all'

export const draftStatusFilterOptions: Array<{
  value: DraftStatusFilter
  label: string
}> = [
  { value: 'toDo', label: 'To do' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'all', label: 'All drafts' },
]

export function draftMatchesStatusFilter(
  draft: ReleaseImportDraft,
  filter: DraftStatusFilter,
) {
  switch (filter) {
    case 'toDo':
      return draft.status === 'ready' || draft.status === 'needsReview'
    case 'skipped':
      return draft.status === 'skipped'
    case 'confirmed':
      return draft.status === 'confirmed'
    case 'all':
      return true
  }
}

export function draftStatusFilterCounts(drafts: ReleaseImportDraft[]) {
  return Object.fromEntries(
    draftStatusFilterOptions.map((option) => [
      option.value,
      drafts.filter((draft) => draftMatchesStatusFilter(draft, option.value))
        .length,
    ]),
  ) as Record<DraftStatusFilter, number>
}

export function draftStatusLabel(status: ReleaseImportDraft['status']) {
  return status === 'needsReview' ? 'needs review' : status
}

export function emptyDraftFilterMessage(filter: DraftStatusFilter) {
  switch (filter) {
    case 'toDo':
      return 'No releases left to review. Choose another status to see skipped or confirmed imports.'
    case 'skipped':
      return 'No skipped releases in this session.'
    case 'confirmed':
      return 'No confirmed releases in this session.'
    case 'all':
      return 'No release drafts in this session.'
  }
}

/**
 * The draft to open when a session is selected: the requested draft when it
 * exists, otherwise the first draft still to review. A session with nothing
 * left to review opens without a draft, so a finished release does not linger
 * in the editor.
 */
export function initialSessionDraft(
  drafts: ReleaseImportDraft[] | null | undefined,
  requestedDraftId = '',
): ReleaseImportDraft | null {
  const items = drafts ?? []
  return (
    items.find((item) => requestedDraftId && item.id === requestedDraftId) ??
    items.find((item) => draftMatchesStatusFilter(item, 'toDo')) ??
    null
  )
}
