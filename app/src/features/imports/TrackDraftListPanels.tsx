import { useState, type ChangeEvent } from 'react'
import type { ArtistRecord } from '../artists/artistsData'
import type {
  DictionaryEntry,
  EntitySuggestion,
  ReleaseImportArtistCredit,
  ReleaseImportDraftTrack,
  ReleaseImportDraftTrackPatch,
  ReleaseImportSourceKind,
  ReleaseImportTrackMode,
} from '../catalog/catalogApi'
import {
  effectiveTrackArtistCredits,
  importArtistCreditName,
} from './importHelpers'
import { ImportEntitySuggestionRow } from './ImportEntitySuggestions'
import { FileMoveHintNote } from './FileMoveHintNote'
import { TrackRatingDetails, TrackRowRating } from './ImportDraftRatings'
import { ImportTrackArtistEditor } from './ImportTrackArtistEditor'
import {
  ImportTrackPlayButton,
  ImportTrackPlaybackError,
} from './ImportTrackPlayback'
import type { ImportTrackPlayback } from './useImportTrackPlayback'
import { SuggestionRow } from './ImportSuggestionRow'
import { useImportEntitySuggestions } from './importEntitySuggestionHooks'

type TrackYearDraft = {
  trackId: string
  value: string
}

type TrackDraftMasterListProps = Readonly<{
  artists: ArtistRecord[]
  playback: ImportTrackPlayback
  selectedTrackId: string
  sourceKind: ReleaseImportSourceKind
  tracks: ReleaseImportDraftTrack[]
  onSelectTrack: (trackId: string) => void
}>

export function TrackDraftMasterList({
  artists,
  playback,
  selectedTrackId,
  sourceKind,
  tracks,
  onSelectTrack,
}: TrackDraftMasterListProps) {
  return (
    <div className="release-tracklist-master imports-tracklist-master">
      {tracks.map((track, index) => (
        <TrackDraftMasterRow
          artists={artists}
          index={index}
          isSelected={track.id === selectedTrackId}
          key={track.id}
          playback={playback}
          track={track}
          sourceKind={sourceKind}
          onSelectTrack={onSelectTrack}
        />
      ))}
    </div>
  )
}

type TrackDraftMasterRowProps = Readonly<{
  artists: ArtistRecord[]
  index: number
  isSelected: boolean
  playback: ImportTrackPlayback
  sourceKind: ReleaseImportSourceKind
  track: ReleaseImportDraftTrack
  onSelectTrack: (trackId: string) => void
}>

function TrackDraftMasterRow({
  artists,
  index,
  isSelected,
  playback,
  sourceKind,
  track,
  onSelectTrack,
}: TrackDraftMasterRowProps) {
  function selectTrack() {
    onSelectTrack(track.id)
  }

  const title = track.title || `Untitled track ${index + 1}`
  const canPlay = playback.canPlay(track)

  return (
    <div className="imports-track-master-item">
      <button
        className={masterRowClassName(isSelected, canPlay)}
        type="button"
        onClick={selectTrack}
      >
        <span className="release-tracklist-master-number">
          {track.position ?? index + 1}
        </span>
        <span className="release-tracklist-master-copy">
          <strong>{title}</strong>
          <span>{trackMasterSummary(track, artists, sourceKind)}</span>
        </span>
        <span className="release-tracklist-master-action">
          {trackReviewState(track)}
        </span>
      </button>
      <TrackRowRating track={track} />
      <ImportTrackPlayButton
        playback={playback}
        track={track}
        trackLabel={title}
        variant="icon"
      />
    </div>
  )
}

type TrackDraftDetailPanelProps = Readonly<{
  artists: ArtistRecord[]
  canInheritReleaseMainArtists: boolean
  creditRoleOptions: DictionaryEntry[]
  defaultTrackMode: () => ReleaseImportTrackMode
  draftArtist: string
  isVariousArtists: boolean
  releaseMainArtistCredits: ReleaseImportArtistCredit[]
  secondaryCreditRoleOptions: DictionaryEntry[]
  selectedTrack: ReleaseImportDraftTrack
  sourceKind: ReleaseImportSourceKind
  isBound: boolean
  selectedTrackCredits: ReleaseImportArtistCredit[]
  selectedTrackIndex: number
  selectedTrackMode: ReleaseImportTrackMode
  selectedTrackVersionYear?: number | null
  selectedTrackYearInputValue: string
  onAddTrackArtist: (trackId: string, name?: string, artistId?: string) => void
  onDraftArtistChange: (name: string) => void
  onDraftArtistIdChange: (artistId: string) => void
  onTrackArtistCreditsChange: (
    trackId: string,
    credits: ReleaseImportArtistCredit[],
  ) => void
  onTrackModeChange: (
    trackId: string,
    trackMode: ReleaseImportTrackMode,
  ) => void
  onTrackPatch: (trackId: string, patch: ReleaseImportDraftTrackPatch) => void
  onTrackYearDraftChange: (draft: TrackYearDraft | null) => void
  playback: ImportTrackPlayback
}>

export function TrackDraftDetailPanel({
  artists,
  canInheritReleaseMainArtists,
  creditRoleOptions,
  defaultTrackMode,
  draftArtist,
  isVariousArtists,
  releaseMainArtistCredits,
  secondaryCreditRoleOptions,
  selectedTrack,
  sourceKind,
  isBound,
  selectedTrackCredits,
  selectedTrackIndex,
  selectedTrackMode,
  selectedTrackVersionYear,
  selectedTrackYearInputValue,
  onAddTrackArtist,
  onDraftArtistChange,
  onDraftArtistIdChange,
  onTrackArtistCreditsChange,
  onTrackModeChange,
  onTrackPatch,
  onTrackYearDraftChange,
  playback,
}: TrackDraftDetailPanelProps) {
  const selectedTrackMatch = selectedTrack.selectedTrackId
    ? selectedTrack.trackSuggestions.find(
        (suggestion) => suggestion.id === selectedTrack.selectedTrackId,
      )
    : null
  const usesCatalogTrack = selectedTrackMode !== 'releaseOnly'

  // Linking applies the row title to the existing Track on confirmation, so
  // start from the linked Track's title instead of silently renaming it.
  function linkExistingTrack(suggestion: EntitySuggestion) {
    onTrackPatch(selectedTrack.id, {
      selectedTrackId: suggestion.id,
      title: suggestion.name,
      trackMode: 'link',
      trackSuggestions: [
        suggestion,
        ...selectedTrack.trackSuggestions.filter(
          (candidate) => candidate.id !== suggestion.id,
        ),
      ],
    })
  }

  return (
    <div className="release-tracklist-detail imports-tracklist-detail">
      <TrackDraftDetailHeader
        playback={playback}
        selectedTrack={selectedTrack}
        sourceKind={sourceKind}
        selectedTrackIndex={selectedTrackIndex}
        onTrackPatch={onTrackPatch}
      />
      <TrackModeControl
        selectedTrack={selectedTrack}
        isBound={isBound}
        selectedTrackMode={selectedTrackMode}
        onTrackModeChange={onTrackModeChange}
      />
      {selectedTrackMatch || selectedTrack.selectedTrackId ? (
        <output className="imports-match-note">
          Existing track selected:{' '}
          {selectedTrackMatch?.name ?? selectedTrack.selectedTrackId}
        </output>
      ) : null}
      {sourceKind === 'localFiles' && selectedTrack.moveHint ? (
        <FileMoveHintNote hint={selectedTrack.moveHint} />
      ) : null}
      <TrackDraftIssues selectedTrack={selectedTrack} />
      <TrackDraftMetadataFields
        selectedTrack={selectedTrack}
        selectedTrackMode={selectedTrackMode}
        selectedTrackVersionYear={selectedTrackVersionYear}
        selectedTrackYearInputValue={selectedTrackYearInputValue}
        onTrackPatch={onTrackPatch}
        onTrackYearDraftChange={onTrackYearDraftChange}
      />
      <TrackRatingDetails track={selectedTrack} />
      {usesCatalogTrack ? (
        <SuggestionRow
          label="Existing track matches"
          suggestions={selectedTrack.trackSuggestions}
          selectedIds={
            selectedTrack.selectedTrackId ? [selectedTrack.selectedTrackId] : []
          }
          onSelect={linkExistingTrack}
          onClear={() =>
            onTrackPatch(selectedTrack.id, {
              selectedTrackId: null,
              trackMode: defaultTrackMode(),
            })
          }
        />
      ) : null}
      {usesCatalogTrack ? (
        <ExistingTrackSearch
          key={selectedTrack.id}
          onSelect={linkExistingTrack}
        />
      ) : null}
      {usesCatalogTrack ? (
        <ImportTrackArtistEditor
          artists={artists}
          canInheritReleaseMainArtists={canInheritReleaseMainArtists}
          creditRoleOptions={creditRoleOptions}
          draftArtist={draftArtist}
          isVariousArtists={isVariousArtists}
          releaseMainArtistCredits={releaseMainArtistCredits}
          secondaryCreditRoleOptions={secondaryCreditRoleOptions}
          selectedTrack={selectedTrack}
          selectedTrackCredits={selectedTrackCredits}
          onAddTrackArtist={onAddTrackArtist}
          onDraftArtistChange={onDraftArtistChange}
          onDraftArtistIdChange={onDraftArtistIdChange}
          onTrackArtistCreditsChange={onTrackArtistCreditsChange}
          onTrackPatch={onTrackPatch}
        />
      ) : null}
    </div>
  )
}

function ExistingTrackSearch({
  onSelect,
}: Readonly<{ onSelect: (suggestion: EntitySuggestion) => void }>) {
  const [query, setQuery] = useState('')
  const suggestions = useImportEntitySuggestions(query, 'track')

  return (
    <div className="imports-existing-track-search">
      <label className="settings-control">
        <span>Find existing track</span>
        <input
          aria-label="Find existing track"
          placeholder="Search tracks in the collection"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {query.trim().length >= 2 ? (
        <ImportEntitySuggestionRow
          emptyLabel="No matching tracks in the collection."
          suggestions={suggestions}
          onSelect={(suggestion) => {
            onSelect(suggestion)
            setQuery('')
          }}
        />
      ) : null}
    </div>
  )
}

type TrackDraftDetailHeaderProps = Readonly<{
  playback: ImportTrackPlayback
  selectedTrack: ReleaseImportDraftTrack
  selectedTrackIndex: number
  sourceKind: ReleaseImportSourceKind
  onTrackPatch: (trackId: string, patch: ReleaseImportDraftTrackPatch) => void
}>

function TrackDraftDetailHeader({
  playback,
  selectedTrack,
  selectedTrackIndex,
  sourceKind,
  onTrackPatch,
}: TrackDraftDetailHeaderProps) {
  function updateSkipped(event: ChangeEvent<HTMLInputElement>) {
    onTrackPatch(selectedTrack.id, { isSkipped: event.target.checked })
  }

  return (
    <div className="release-tracklist-detail-header">
      <div>
        <h4>Track {selectedTrackIndex + 1} details</h4>
        <p>
          {sourceKind === 'externalMetadata'
            ? 'Metadata-only track row'
            : selectedTrack.relativePath}
        </p>
      </div>
      <div className="imports-track-detail-actions">
        <ImportTrackPlayButton
          playback={playback}
          track={selectedTrack}
          trackLabel={selectedTrack.title}
          variant="labelled"
        />
        <label className="compact-checkbox">
          <input
            checked={selectedTrack.isSkipped}
            type="checkbox"
            onChange={updateSkipped}
          />
          <span>Skip track</span>
        </label>
      </div>
      <ImportTrackPlaybackError playback={playback} track={selectedTrack} />
    </div>
  )
}

type TrackModeControlProps = Readonly<{
  selectedTrack: ReleaseImportDraftTrack
  selectedTrackMode: ReleaseImportTrackMode
  isBound: boolean
  onTrackModeChange: (
    trackId: string,
    trackMode: ReleaseImportTrackMode,
  ) => void
}>

function TrackModeControl({
  selectedTrack,
  selectedTrackMode,
  isBound,
  onTrackModeChange,
}: TrackModeControlProps) {
  function updateTrackMode(event: ChangeEvent<HTMLSelectElement>) {
    onTrackModeChange(
      selectedTrack.id,
      event.target.value as ReleaseImportTrackMode,
    )
  }

  return (
    <label className="settings-control imports-track-mode-control">
      <span>Track mode</span>
      <select value={selectedTrackMode} onChange={updateTrackMode}>
        <option value="create">Create Track</option>
        <option disabled={isBound} value="releaseOnly">
          Release-only row
        </option>
        <option disabled={!selectedTrack.selectedTrackId} value="link">
          Link existing Track
        </option>
      </select>
    </label>
  )
}

type TrackDraftIssuesProps = Readonly<{
  selectedTrack: ReleaseImportDraftTrack
}>

function TrackDraftIssues({ selectedTrack }: TrackDraftIssuesProps) {
  if (selectedTrack.issues.length === 0) {
    return null
  }

  return (
    <output className="imports-issue-list">
      {selectedTrack.issues.map((issue, index) => (
        <span
          className="imports-issue-item"
          key={`${issue.code}:${issue.message}:${index}`}
        >
          <strong>{issue.severity}</strong> {issue.message}
        </span>
      ))}
    </output>
  )
}

type TrackDraftMetadataFieldsProps = Readonly<{
  selectedTrack: ReleaseImportDraftTrack
  selectedTrackMode: ReleaseImportTrackMode
  selectedTrackVersionYear?: number | null
  selectedTrackYearInputValue: string
  onTrackPatch: (trackId: string, patch: ReleaseImportDraftTrackPatch) => void
  onTrackYearDraftChange: (draft: TrackYearDraft | null) => void
}>

function TrackDraftMetadataFields({
  selectedTrack,
  selectedTrackMode,
  selectedTrackVersionYear,
  selectedTrackYearInputValue,
  onTrackPatch,
  onTrackYearDraftChange,
}: TrackDraftMetadataFieldsProps) {
  function updatePosition(event: ChangeEvent<HTMLInputElement>) {
    onTrackPatch(selectedTrack.id, {
      position: Number.parseInt(event.target.value, 10) || null,
    })
  }

  function updateDisc(event: ChangeEvent<HTMLInputElement>) {
    onTrackPatch(selectedTrack.id, { disc: event.target.value })
  }

  function updateSide(event: ChangeEvent<HTMLInputElement>) {
    onTrackPatch(selectedTrack.id, { side: event.target.value })
  }

  function updateTitle(event: ChangeEvent<HTMLInputElement>) {
    onTrackPatch(selectedTrack.id, { title: event.target.value })
  }

  function focusYear() {
    onTrackYearDraftChange({
      trackId: selectedTrack.id,
      value: selectedTrackVersionYear?.toString() ?? '',
    })
  }

  function clearYearDraft() {
    onTrackYearDraftChange(null)
  }

  function updateYear(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value.replace(/\D/g, '').slice(0, 4)
    onTrackYearDraftChange({
      trackId: selectedTrack.id,
      value: nextValue,
    })
    onTrackPatch(selectedTrack.id, {
      versionYear: Number.parseInt(nextValue, 10) || null,
      ...(selectedTrack.sourceKind === 'localFiles'
        ? { hasExplicitVersionYear: true }
        : {}),
    })
  }

  return (
    <div className="imports-track-detail-grid">
      <label className="settings-control imports-position-field">
        <span>No.</span>
        <input value={selectedTrack.position ?? ''} onChange={updatePosition} />
      </label>
      <label className="settings-control">
        <span>Disc</span>
        <input
          aria-label="Disc"
          value={selectedTrack.disc ?? ''}
          onChange={updateDisc}
        />
      </label>
      <label className="settings-control">
        <span>Side</span>
        <input
          aria-label="Side"
          value={selectedTrack.side ?? ''}
          onChange={updateSide}
        />
      </label>
      {selectedTrackMode === 'create' ? (
        <label className="settings-control imports-track-year-field">
          <span>Track year</span>
          <input
            aria-label="Track year"
            inputMode="numeric"
            maxLength={4}
            value={selectedTrackYearInputValue}
            onBlur={clearYearDraft}
            onChange={updateYear}
            onFocus={focusYear}
          />
        </label>
      ) : null}
      <label className="settings-control release-track-title-field">
        <span>Track title</span>
        <input value={selectedTrack.title} onChange={updateTitle} />
      </label>
    </div>
  )
}

function masterRowClassName(isSelected: boolean, canPlay: boolean) {
  return [
    'release-tracklist-master-row',
    isSelected ? 'is-selected' : '',
    canPlay ? 'has-play-action' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

function trackMasterSummary(
  track: ReleaseImportDraftTrack,
  artists: ArtistRecord[],
  sourceKind: ReleaseImportSourceKind,
) {
  const positionContext = [track.disc, track.side ? `Side ${track.side}` : '']
    .filter(Boolean)
    .join(' · ')

  return (
    positionContext ||
    effectiveTrackArtistCredits(track)
      .map((credit) => importArtistCreditName(credit, artists))
      .filter(Boolean)
      .join(', ') ||
    (sourceKind === 'externalMetadata' ? 'Metadata row' : track.relativePath)
  )
}

function trackReviewState(track: ReleaseImportDraftTrack) {
  if (track.isSkipped) {
    return 'Skipped'
  }

  if (track.selectedTrackId) {
    return 'Matched'
  }

  if (track.trackMode === 'releaseOnly') {
    return 'Release-only'
  }

  if ((track.trackMode ?? 'create') === 'create') {
    return 'New Track'
  }

  return track.issues.length > 0 ? 'Review' : 'Edit'
}
