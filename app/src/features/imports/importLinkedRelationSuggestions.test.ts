import { describe, expect, it } from 'vitest'
import type {
  ImportRelationSuggestion,
  ReleaseImportDraft,
  ReleaseImportDraftTrack,
} from '../catalog/catalogApi'
import { withoutLinkedTrackSuggestions } from './importWorkspaceHelpers'

const version = { kind: 'draftTrack', id: 'version' } as const
const base = { kind: 'draftTrack', id: 'base' } as const
const collectionTrack = { kind: 'existingTrack', id: 'quasar' } as const

function suggestion(
  overrides: Partial<ImportRelationSuggestion> = {},
): ImportRelationSuggestion {
  const payload = overrides.suggested ?? {
    source: version,
    target: collectionTrack,
    relationTypeCode: 'remixOf',
  }
  return {
    id: 'suggestion',
    draftId: 'draft',
    token: 'Original Mix',
    confidence: 90,
    decision: 'pending',
    applicationMode: 'bestEffort',
    isModified: false,
    suggested: payload,
    reviewed: payload,
    targetOptions: [],
    ...overrides,
  }
}

function draft(
  versionRow: Partial<ReleaseImportDraftTrack>,
  baseRow: Partial<ReleaseImportDraftTrack> = {},
) {
  return {
    id: 'draft',
    tracks: [
      { id: 'version', title: 'Quasar (Original Mix)', ...versionRow },
      { id: 'base', title: 'Quasar', ...baseRow },
    ],
  } as ReleaseImportDraft
}

const linked = {
  selectedTrackId: 'quasar',
  title: 'Quasar',
  titleBeforeLink: 'Quasar (Original Mix)',
}

describe('relation suggestions for linked import rows', () => {
  it('hides a pending suggestion while its row is linked', () => {
    const items = [suggestion()]

    expect(withoutLinkedTrackSuggestions(items, draft(linked))).toEqual([])
    expect(withoutLinkedTrackSuggestions(items, draft({}))).toEqual(items)
  })

  it.each([
    { decision: 'accepted' },
    { decision: 'rejected' },
    { applicationMode: 'required' },
  ] as const)('keeps a linked row suggestion with %o', (overrides) => {
    const items = [suggestion(overrides)]

    expect(withoutLinkedTrackSuggestions(items, draft(linked))).toEqual(items)
  })

  it.each([
    { direction: 'version to base', source: version, target: base },
    { direction: 'base to version', source: base, target: version },
  ])('follows the version row for $direction', ({ source, target }) => {
    const items = [suggestion({ suggested: { source, target } })]

    expect(
      withoutLinkedTrackSuggestions(
        items,
        draft({}, { selectedTrackId: 'quasar' }),
      ),
    ).toEqual(items)
    expect(withoutLinkedTrackSuggestions(items, draft(linked))).toEqual([])
  })

  it('is not confused by a base title that contains the version word', () => {
    const items = [
      suggestion({
        token: 'Dub',
        suggested: { source: base, target: version },
      }),
    ]
    const versionRow = { title: 'Dub Life (Dub)' }
    const baseRow = { title: 'Dub Life' }

    expect(
      withoutLinkedTrackSuggestions(
        items,
        draft(versionRow, { ...baseRow, selectedTrackId: 'dub-life' }),
      ),
    ).toEqual(items)
    expect(
      withoutLinkedTrackSuggestions(
        items,
        draft({ ...versionRow, selectedTrackId: 'dub-life-dub' }, baseRow),
      ),
    ).toEqual([])
  })
})
