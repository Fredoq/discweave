import { describe, expect, it } from 'vitest'
import type { ReleaseImportDraft } from '../catalog/catalogApi'
import { initialSessionDraft } from './importDraftStatusFilter'

function draft(id: string, status: ReleaseImportDraft['status']) {
  return { id, status } as unknown as ReleaseImportDraft
}

describe('initialSessionDraft', () => {
  it('opens the first draft still to review', () => {
    const drafts = [
      draft('done', 'confirmed'),
      draft('skipped', 'skipped'),
      draft('next', 'needsReview'),
      draft('later', 'ready'),
    ]

    expect(initialSessionDraft(drafts)?.id).toBe('next')
  })

  it('opens no draft when every release is confirmed or skipped', () => {
    const drafts = [draft('done', 'confirmed'), draft('skipped', 'skipped')]

    expect(initialSessionDraft(drafts)).toBeNull()
  })

  it('opens no draft for an empty session', () => {
    expect(initialSessionDraft([])).toBeNull()
    expect(initialSessionDraft(undefined)).toBeNull()
  })

  it('keeps an explicitly requested draft whatever its status', () => {
    const drafts = [draft('next', 'ready'), draft('done', 'confirmed')]

    expect(initialSessionDraft(drafts, 'done')?.id).toBe('done')
  })

  it('falls back to the first draft to review when the request is unknown', () => {
    const drafts = [draft('done', 'confirmed'), draft('next', 'ready')]

    expect(initialSessionDraft(drafts, 'missing')?.id).toBe('next')
  })
})
