import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import * as h from '../../test/appTestHarness'
import { importSessionDetailResponse } from '../../test/importsDesktopFixtures'
import type { ReleaseImportDraft } from '../catalog/catalogApi'
import { DraftEditor } from './ImportDraftEditor'
import { draftValidationMessage } from './importHelpers'
h.setupAppTestHooks()

async function wantedDraft(): Promise<ReleaseImportDraft> {
  const session = (await importSessionDetailResponse('needsReview').json()) as {
    drafts: ReleaseImportDraft[]
  }
  return {
    ...session.drafts[0],
    id: 'wanted-draft',
    isRecommendedRelease: true,
    sourceKind: 'externalMetadata',
    sourcePath: null,
    relativePath: null,
    collectionItemIntent: { kind: 'newWanted', medium: null },
    externalSources: [
      {
        providerCode: 'discogs',
        resourceType: 'release',
        externalId: '123',
        sourceUrl: 'https://www.discogs.com/release/123',
      },
    ],
  }
}

const noArtwork = {
  selected: null,
  candidates: [],
  canEdit: true,
  warnings: [],
}

function renderEditor(
  initial: ReleaseImportDraft,
  onConfirm = vi.fn(),
  onSave: (draft: ReleaseImportDraft) => void = vi.fn(),
  artwork: (method?: string) => object = () => noArtwork,
) {
  vi.stubGlobal(
    'fetch',
    vi.fn<Window['fetch']>((_, init) =>
      Promise.resolve(h.jsonResponse(artwork(init?.method))),
    ),
  )
  function Editor() {
    const [draft, setDraft] = useState(initial)
    return (
      <DraftEditor
        sessionId="session"
        actionError={null}
        artists={[]}
        creditRoleOptions={h.defaultCatalogDictionaries.creditRole}
        dictionaries={h.defaultCatalogDictionaries}
        draft={draft}
        genreOptions={h.defaultCatalogDictionaries.genre}
        releaseTypeOptions={h.defaultCatalogDictionaries.releaseType}
        validationMessage={draftValidationMessage(draft)}
        onChange={setDraft}
        onSave={() => onSave(draft)}
        onConfirm={onConfirm}
        onSkip={vi.fn()}
      />
    )
  }
  h.render(<Editor />)
}

describe('Wanted release draft', () => {
  it('uses the import editor and asks only for a Wanted medium', async () => {
    const user = h.userEvent.setup()
    const onConfirm = vi.fn()
    renderEditor(await wantedDraft(), onConfirm)

    expect(h.screen.getByRole('textbox', { name: 'Title' })).toBeEnabled()
    expect(h.screen.getByLabelText('Create catalog tracks')).toBeVisible()
    expect(
      h.screen.getByRole('region', { name: 'Import cover artwork' }),
    ).toBeVisible()
    expect(
      h.screen.queryByText('Collection provenance'),
    ).not.toBeInTheDocument()
    expect(
      h.screen.queryByLabelText('Collection action'),
    ).not.toBeInTheDocument()

    const confirm = h.screen.getByRole('button', { name: 'Add to Wanted' })
    expect(confirm).toBeDisabled()
    await user.selectOptions(h.screen.getByLabelText('Medium'), 'digital')
    await user.click(confirm)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('can go straight to the collection and keeps the chosen medium', async () => {
    const user = h.userEvent.setup()
    renderEditor(await wantedDraft())

    await user.selectOptions(h.screen.getByLabelText('Medium'), 'digital')
    await user.click(h.screen.getByRole('radio', { name: /Collection/ }))

    expect(h.screen.getByLabelText('Medium')).toHaveValue('digital')
    expect(
      h.screen.getByRole('button', { name: 'Add to collection' }),
    ).toBeEnabled()
  })

  it('saves with the revision that a new cover gave the draft', async () => {
    const user = h.userEvent.setup()
    const onSave = vi.fn<(draft: ReleaseImportDraft) => void>()
    const cover = {
      id: 'front',
      fileName: 'front.png',
      contentType: 'image/png',
      sizeBytes: 1024,
      url: '/api/front',
      sourcePath: null,
    }
    renderEditor(
      { ...(await wantedDraft()), externalReviewRevision: 1 },
      vi.fn(),
      onSave,
      (method) => ({
        selected: method === 'PUT' ? cover : null,
        candidates: [cover],
        canEdit: true,
        warnings: [],
        externalReviewRevision: method === 'PUT' ? 2 : 1,
      }),
    )

    await user.type(h.screen.getByRole('textbox', { name: 'Title' }), ' edited')
    await user.click(
      await h.screen.findByRole('button', { name: 'Use front.png as cover' }),
    )
    await h.screen.findByText('Cover saved to this draft.')
    await user.click(h.screen.getByRole('button', { name: 'Save' }))

    const saved = onSave.mock.calls[0][0]
    expect(saved.externalReviewRevision).toBe(2)
    expect(saved.title).toMatch(/ edited$/)
  })

  it('links back to the label catalog that opened the draft', async () => {
    window.history.replaceState(
      {},
      '',
      '/imports?session=session&draft=wanted-draft&fromLabel=label-1',
    )
    renderEditor({ ...(await wantedDraft()), status: 'confirmed' })

    expect(h.screen.getByText('Added to Wanted.')).toBeVisible()
    expect(
      h.screen.getByRole('link', { name: 'Back to label catalog' }),
    ).toHaveAttribute('href', '/labels?label=label-1&view=discogs')
    expect(
      h.screen.getByRole('link', { name: 'View on Discogs' }),
    ).toHaveAttribute('href', 'https://www.discogs.com/release/123')
    window.history.replaceState({}, '', '/')
  })
})
