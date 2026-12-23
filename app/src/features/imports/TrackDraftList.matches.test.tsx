import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReleaseImportDraftTrack, TrackMatch } from '../catalog/catalogApi'
import { TrackDraftList } from './TrackDraftList'

const exact: TrackMatch = {
  id: 'track-exact',
  name: 'Rusty Nails',
  hasNoTitle: false,
  match: 'exact',
  reason: 'titleAndArtists',
  sharedArtists: ['Moderat'],
  viaAlias: false,
  artists: ['Moderat'],
  versionYear: 2009,
  durationSeconds: 253,
  release: { id: 'release-1', title: 'Moderat', position: 2 },
}

function draftTrack(
  patch: Partial<ReleaseImportDraftTrack> = {},
): ReleaseImportDraftTrack {
  return {
    id: 'row-1',
    sourceKind: 'externalMetadata',
    filePath: null,
    relativePath: null,
    format: null,
    sizeBytes: null,
    lastModifiedAt: null,
    localFile: null,
    title: 'rusty nails',
    durationSeconds: 254,
    artistNames: ['Moderat'],
    artistCredits: [{ name: 'Moderat', role: 'mainArtist' }],
    artistSuggestions: [],
    trackSuggestions: [exact],
    trackMode: 'create',
    isSkipped: false,
    selectedArtistIds: [],
    issues: [],
    ...patch,
  } as ReleaseImportDraftTrack
}

function renderList(
  track: ReleaseImportDraftTrack,
  boundTrackId: string | null = null,
) {
  const onChange = vi.fn()
  function Host() {
    const [tracks, setTracks] = useState([track])
    return (
      <TrackDraftList
        artists={[]}
        boundTrackId={boundTrackId}
        createCatalogTracks
        creditRoleOptions={[]}
        draftId="draft-1"
        isVariousArtists={false}
        releaseMainArtistCredits={[]}
        sourceKind="externalMetadata"
        tracks={tracks}
        onChange={(next) => {
          onChange(next[0])
          setTracks(next)
        }}
      />
    )
  }
  render(<Host />)
  return onChange
}

afterEach(cleanup)

describe('import track matches', () => {
  it('describes a match and restores the row title when the link is removed', async () => {
    const user = userEvent.setup()
    const onChange = renderList(draftTrack())
    const choices = screen.getByRole('group', { name: 'Add this track as' })

    expect(screen.getByText('1 exact match')).toBeVisible()
    expect(screen.getByText(/1 with matches/)).toBeVisible()
    expect(within(choices).getByText('Moderat · 2009 · 4:13')).toBeVisible()
    expect(within(choices).getByText('On Moderat, track 2')).toBeVisible()
    expect(
      within(choices).getByText('Title and all main artists match'),
    ).toBeVisible()

    await user.click(screen.getByRole('radio', { name: /^Rusty Nails, Exact/ }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selectedTrackId: 'track-exact',
        title: 'Rusty Nails',
        trackMode: 'link',
      }),
    )
    expect(screen.getByText('Linked')).toBeVisible()

    await user.click(screen.getByRole('radio', { name: /^New track/ }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selectedTrackId: null,
        title: 'rusty nails',
        trackMode: 'create',
      }),
    )
  })

  it('restores the row title and marker of a link saved earlier', async () => {
    const user = userEvent.setup()
    const onChange = renderList(
      draftTrack({
        title: 'Rusty Nails',
        titleBeforeLink: 'Untitled (Dub)',
        hadNoTitleBeforeLink: true,
        selectedTrackId: 'track-exact',
        trackMode: 'link',
      }),
    )

    await user.click(screen.getByRole('radio', { name: /^New track/ }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selectedTrackId: null,
        title: 'Untitled (Dub)',
        hasNoTitle: true,
        titleBeforeLink: null,
      }),
    )
  })

  it('keeps the first row title when switching links and an edited title when leaving', async () => {
    const user = userEvent.setup()
    const second = { ...exact, id: 'track-second', name: 'Rusty Nails (Live)' }
    const onChange = renderList(
      draftTrack({ trackSuggestions: [exact, second] }),
    )

    await user.click(screen.getByRole('radio', { name: /^Rusty Nails, Exact/ }))
    await user.click(screen.getByRole('radio', { name: /^Rusty Nails.*Live/ }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'Rusty Nails (Live)',
        titleBeforeLink: 'rusty nails',
      }),
    )

    const title = screen.getByRole('textbox', { name: 'Track title' })
    await user.clear(title)
    await user.type(title, 'Edited')
    await user.click(screen.getByRole('radio', { name: /^New track/ }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Edited', titleBeforeLink: null }),
    )
  })

  it('explains a match found through a credited remixer', () => {
    renderList(
      draftTrack({
        title: 'Rusty Nails (Shackleton Remix)',
        trackSuggestions: [
          { ...exact, match: 'possible', reason: 'remixerCredit' },
        ],
      }),
    )

    expect(
      screen.getByText(
        'Same remixer, named in the track’s credits. Shared artist: Moderat',
      ),
    ).toBeVisible()
  })

  it('does not offer a release-only row for the chosen original', () => {
    renderList(draftTrack(), 'row-1')

    expect(
      screen.getByRole('radio', { name: /^Release-only row/ }),
    ).toBeDisabled()
  })

  it('marks a track without a title and edits only its version', async () => {
    const user = userEvent.setup()
    const onChange = renderList(
      draftTrack({ title: 'Untitled (Dub)', trackSuggestions: [] }),
    )

    await user.click(screen.getByRole('checkbox', { name: 'No title' }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Untitled (Dub)', hasNoTitle: true }),
    )
    expect(screen.getByRole('textbox', { name: 'Track title' })).toBeDisabled()

    const version = screen.getByRole('textbox', { name: 'Version' })
    await user.clear(version)
    await user.type(version, 'Remix (Part 2)')
    expect(version).toHaveValue('Remix (Part 2)')
    expect(
      screen.getByText('File names and tags keep “Untitled (Remix (Part 2))”.'),
    ).toBeVisible()

    await user.click(screen.getByRole('checkbox', { name: 'No title' }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'Untitled (Remix (Part 2))',
        hasNoTitle: false,
      }),
    )
  })

  it('does not take over while a real title starting with Untitled is typed', async () => {
    const user = userEvent.setup()
    const onChange = renderList(draftTrack({ title: 'x' }))
    const title = screen.getByRole('textbox', { name: 'Track title' })

    await user.clear(title)
    await user.type(title, 'Untitled Love')
    await user.tab()

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Untitled Love' }),
    )
    expect(screen.getByRole('checkbox', { name: 'No title' })).not.toBeChecked()
  })
})
