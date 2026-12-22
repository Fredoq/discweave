import { useState } from 'react'
import type { ArtistRecord } from '../artists/artistsData'
import type {
  DictionaryEntry,
  RatingCriterion,
  ReleaseImportArtistCredit,
  ReleaseImportDraftTrack,
  ReleaseImportDraftTrackPatch,
  ReleaseImportSourceKind,
  ReleaseImportTrackMode,
  TrackMatch,
} from '../catalog/catalogApi'
import {
  effectiveTrackArtistCredits,
  withTrackArtistCredits,
} from './importHelpers'
import { countTracksWithMatches } from './importTrackMatches'
import { useImportTrackPlayback } from './useImportTrackPlayback'
import { DraftRatingsProvider, ReleaseRatingBar } from './ImportDraftRatings'
import {
  TrackDraftDetailPanel,
  TrackDraftMasterList,
} from './TrackDraftListPanels'

type TrackDraftListProps = Readonly<{
  artists: ArtistRecord[]
  createCatalogTracks: boolean
  creditRoleOptions: DictionaryEntry[]
  draftId: string
  isVariousArtists: boolean
  ratingCriteria?: RatingCriterion[]
  releaseMainArtistCredits: ReleaseImportArtistCredit[]
  releaseYear?: number | null
  sourceKind: ReleaseImportSourceKind
  boundTrackId?: string | null
  tracks: ReleaseImportDraftTrack[]
  onChange: (tracks: ReleaseImportDraftTrack[]) => void
}>

type LinkedTitle = {
  linkedTitle: string
  original: { title: string; hasNoTitle?: boolean }
}

type TrackYearDraft = {
  trackId: string
  value: string
}

export function TrackDraftList({
  artists,
  createCatalogTracks,
  creditRoleOptions,
  draftId,
  isVariousArtists,
  ratingCriteria = [],
  releaseMainArtistCredits,
  releaseYear,
  sourceKind,
  boundTrackId,
  tracks,
  onChange,
}: TrackDraftListProps) {
  const [selectedTrackId, setSelectedTrackId] = useState('')
  const [draftArtist, setDraftArtist] = useState('')
  const [draftArtistId, setDraftArtistId] = useState('')
  const [trackYearDraft, setTrackYearDraft] = useState<TrackYearDraft | null>(
    null,
  )
  const [linkedTitles, setLinkedTitles] = useState<Record<string, LinkedTitle>>(
    {},
  )
  const playback = useImportTrackPlayback()
  const selectedTrack =
    tracks.find((track) => track.id === selectedTrackId) ??
    tracks.find((track) => !track.isSkipped) ??
    tracks[0] ??
    null
  const selectedTrackIndex = selectedTrack
    ? tracks.findIndex((track) => track.id === selectedTrack.id)
    : -1
  const secondaryCreditRoleOptions = creditRoleOptions.filter(
    (role) => role.code !== 'mainArtist',
  )
  const canInheritReleaseMainArtists = isVariousArtists === false

  function updateTrack(trackId: string, patch: ReleaseImportDraftTrackPatch) {
    onChange(
      tracks.map((track) =>
        track.id === trackId ? { ...track, ...patch } : track,
      ),
    )
  }

  function updateTrackArtistCredits(
    trackId: string,
    credits: ReleaseImportArtistCredit[],
  ) {
    onChange(
      tracks.map((track) =>
        track.id === trackId ? withTrackArtistCredits(track, credits) : track,
      ),
    )
  }

  function updateTrackMode(trackId: string, trackMode: ReleaseImportTrackMode) {
    const track = tracks.find((item) => item.id === trackId)
    if (
      !track ||
      (sourceKind === 'externalMetadata' &&
        boundTrackId === trackId &&
        trackMode === 'releaseOnly')
    ) {
      return
    }

    // Leaving a link brings back the row's own title unless it was edited since.
    const linked = linkedTitles[trackId]
    updateTrack(trackId, {
      trackMode,
      selectedTrackId: null,
      ...(linked && track.title === linked.linkedTitle ? linked.original : {}),
    })
  }

  // Confirmation applies the row title to the linked track, so start from the
  // linked track's title instead of silently renaming it.
  function linkTrack(trackId: string, match: TrackMatch) {
    const track = tracks.find((item) => item.id === trackId)
    if (!track) {
      return
    }

    const previous = linkedTitles[trackId]
    const original =
      previous && track.title === previous.linkedTitle
        ? previous.original
        : { title: track.title, hasNoTitle: track.hasNoTitle }
    setLinkedTitles({
      ...linkedTitles,
      [trackId]: { linkedTitle: match.name, original },
    })
    updateTrack(trackId, {
      selectedTrackId: match.id,
      title: match.name,
      hasNoTitle: match.hasNoTitle,
      trackMode: 'link',
      trackSuggestions: track.trackSuggestions.some(({ id }) => id === match.id)
        ? track.trackSuggestions
        : [{ ...match, match: 'linked' }, ...track.trackSuggestions],
    })
  }

  function defaultTrackMode(): ReleaseImportTrackMode {
    return createCatalogTracks ? 'create' : 'releaseOnly'
  }

  function addTrackArtist(
    trackId: string,
    name = draftArtist,
    artistId = draftArtistId,
  ) {
    const artistName = name.trim()
    if (!artistName && !artistId) {
      return
    }

    const track = tracks.find((item) => item.id === trackId)
    if (!track) {
      return
    }

    const existingArtist = artists.find((artist) => artist.id === artistId)
    updateTrackArtistCredits(trackId, [
      ...effectiveTrackArtistCredits(track),
      {
        artistId: artistId || null,
        name: existingArtist?.name ?? artistName,
        role:
          isVariousArtists && effectiveTrackArtistCredits(track).length === 0
            ? 'mainArtist'
            : '',
      },
    ])
    setDraftArtist('')
    setDraftArtistId('')
  }

  if (!selectedTrack) {
    return (
      <div className="imports-tracklist-editor">
        <div className="release-tracklist-toolbar imports-tracklist-toolbar">
          <div>
            <strong>Tracklist</strong>
            <span>No tracks found.</span>
          </div>
        </div>
      </div>
    )
  }

  const matchCount = countTracksWithMatches(tracks)
  const selectedTrackCredits = effectiveTrackArtistCredits(selectedTrack)
  const selectedTrackMode =
    selectedTrack.trackMode ??
    (selectedTrack.selectedTrackId ? 'link' : defaultTrackMode())
  const selectedTrackVersionYear =
    selectedTrack.sourceKind === 'localFiles' &&
    selectedTrack.hasExplicitVersionYear
      ? selectedTrack.versionYear
      : (selectedTrack.versionYear ?? releaseYear)
  const selectedTrackYearInputValue =
    trackYearDraft?.trackId === selectedTrack.id
      ? trackYearDraft.value
      : (selectedTrackVersionYear?.toString() ?? '')

  return (
    <DraftRatingsProvider
      createCatalogTracks={createCatalogTracks}
      criteria={ratingCriteria}
      draftId={draftId}
    >
      <ReleaseRatingBar />
      <div className="imports-tracklist-editor">
        <div className="release-tracklist-toolbar imports-tracklist-toolbar">
          <div>
            <strong>Tracklist</strong>
            <span>
              {tracks.length} tracks
              {matchCount > 0 ? ` · ${matchCount} with matches` : ''} · selected
              track {selectedTrackIndex + 1}
            </span>
          </div>
        </div>
        <div className="release-tracklist-layout imports-tracklist-layout">
          <TrackDraftMasterList
            artists={artists}
            playback={playback}
            selectedTrackId={selectedTrack.id}
            tracks={tracks}
            sourceKind={sourceKind}
            onSelectTrack={setSelectedTrackId}
          />
          <TrackDraftDetailPanel
            artists={artists}
            canInheritReleaseMainArtists={canInheritReleaseMainArtists}
            creditRoleOptions={creditRoleOptions}
            draftArtist={draftArtist}
            isVariousArtists={isVariousArtists}
            releaseMainArtistCredits={releaseMainArtistCredits}
            secondaryCreditRoleOptions={secondaryCreditRoleOptions}
            selectedTrack={selectedTrack}
            sourceKind={sourceKind}
            isBound={selectedTrack.id === boundTrackId}
            selectedTrackCredits={selectedTrackCredits}
            selectedTrackIndex={selectedTrackIndex}
            selectedTrackMode={selectedTrackMode}
            selectedTrackVersionYear={selectedTrackVersionYear}
            selectedTrackYearInputValue={selectedTrackYearInputValue}
            onAddTrackArtist={addTrackArtist}
            onDraftArtistChange={setDraftArtist}
            onDraftArtistIdChange={setDraftArtistId}
            onLinkTrack={linkTrack}
            onTrackArtistCreditsChange={updateTrackArtistCredits}
            onTrackModeChange={updateTrackMode}
            onTrackPatch={updateTrack}
            onTrackYearDraftChange={setTrackYearDraft}
            playback={playback}
          />
        </div>
      </div>
    </DraftRatingsProvider>
  )
}
