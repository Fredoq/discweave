import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as h from '../../test/appTestHarness'
import { importSessionDetailResponse } from '../../test/importsDesktopFixtures'
import type {
  ImportWantedMatch,
  ReleaseImportDraft,
} from '../catalog/catalogApi'
import { DraftEditor } from './ImportDraftEditor'
import { draftValidationMessage } from './importHelpers'
h.setupAppTestHooks()

const digitalMatch: ImportWantedMatch = {
  releaseId: 'wanted-1',
  title: '50Weapons #BeatportDecade Techno',
  artistNames: ['Various Artists'],
  year: 2014,
  wantedMediums: ['digital'],
  isSameDiscogsRelease: true,
  matchedTrackCount: 5,
  includedTrackCount: 6,
}

async function renderEditor(matches: ImportWantedMatch[]) {
  const session = (await importSessionDetailResponse('needsReview').json()) as {
    drafts: ReleaseImportDraft[]
  }
  const onConfirm = vi.fn()
  vi.stubGlobal(
    'fetch',
    vi.fn<Window['fetch']>((input) =>
      Promise.resolve(
        h.jsonResponse(
          typeof input === 'string' && input.includes('/wanted-matches')
            ? matches
            : { selected: null, candidates: [], canEdit: true, warnings: [] },
        ),
      ),
    ),
  )
  function Editor() {
    const [draft, setDraft] = useState(session.drafts[0])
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
        onSave={vi.fn()}
        onConfirm={onConfirm}
        onSkip={vi.fn()}
      />
    )
  }
  h.render(<Editor />)
  return onConfirm
}

describe('Files of a Wanted release', () => {
  beforeEach(() => {
    vi.stubGlobal('__discweaveUseRealCatalogApi', true)
  })

  it('go to the wanted digital release unless the collector declines', async () => {
    const user = h.userEvent.setup()
    const onConfirm = await renderEditor([digitalMatch])

    expect(
      await h.screen.findByRole('radio', { name: /BeatportDecade/ }),
    ).toBeChecked()
    expect(
      h.screen.getByText(/5 of 6 files match.*becomes Owned/),
    ).toBeVisible()
    await user.click(h.screen.getByRole('button', { name: 'Confirm' }))
    expect(onConfirm).toHaveBeenLastCalledWith('wanted-1')

    await user.click(h.screen.getByRole('radio', { name: /Separate release/ }))
    await user.click(h.screen.getByRole('button', { name: 'Confirm' }))
    expect(onConfirm).toHaveBeenLastCalledWith(null)
  })

  it('stay a separate release when only another medium is wanted', async () => {
    await renderEditor([{ ...digitalMatch, wantedMediums: ['vinyl'] }])

    expect(
      await h.screen.findByRole('radio', { name: /Separate release/ }),
    ).toBeChecked()
    expect(h.screen.getByText(/Vinyl stays in Wanted/)).toBeVisible()
  })

  it('wait for new offers after the draft is edited', async () => {
    const user = h.userEvent.setup()
    await renderEditor([digitalMatch])
    await h.screen.findByRole('radio', { name: /BeatportDecade/ })
    const confirm = h.screen.getByRole('button', { name: 'Confirm' })
    expect(confirm).toBeEnabled()

    await user.type(h.screen.getByLabelText('Title'), '!')
    expect(confirm).toBeDisabled()
    await h.waitFor(() => expect(confirm).toBeEnabled())
  })

  it('fill the digital copy of a release that is in the collection', async () => {
    const user = h.userEvent.setup()
    const onConfirm = await renderEditor([
      { ...digitalMatch, wantedMediums: [], hasDigitalCopy: true },
    ])

    expect(
      await h.screen.findByRole('heading', {
        name: 'Already in the collection',
      }),
    ).toBeVisible()
    expect(h.screen.getByText(/They fill its digital copy/)).toBeVisible()
    await user.click(h.screen.getByRole('button', { name: 'Confirm' }))
    expect(onConfirm).toHaveBeenLastCalledWith('wanted-1')
  })

  it('stay a separate release when the collection has no digital copy of it', async () => {
    await renderEditor([
      {
        ...digitalMatch,
        isSameDiscogsRelease: false,
        wantedMediums: [],
        hasDigitalCopy: false,
      },
    ])

    expect(
      await h.screen.findByRole('radio', { name: /Separate release/ }),
    ).toBeChecked()
  })
})
