import type { ChangeEvent } from 'react'
import type { ArtistRecord } from '../artists/artistsData'
import type {
  DictionaryEntry,
  ReleaseImportArtistCredit,
  ReleaseImportDraftTrack,
  ReleaseImportDraftTrackPatch,
  ReleaseImportSourceKind,
  ReleaseImportTrackMode,
  TrackMatch,
} from '../catalog/catalogApi'
import {
  effectiveTrackArtistCredits,
  importArtistCreditName,
} from './importHelpers'
import { FileMoveHintNote } from './FileMoveHintNote'
import { TrackRatingDetails, TrackRowRating } from './ImportDraftRatings'
import { ImportTrackArtistEditor } from './ImportTrackArtistEditor'
import {
  ImportTrackPlayButton,
  ImportTrackPlaybackError,
} from './ImportTrackPlayback'
import type { ImportTrackPlayback } from './useImportTrackPlayback'
import { ImportTrackTargetPicker } from './ImportTrackTargetPicker'
import { trackRowStatus } from './importTrackMatches'
import { TrackTitle } from '../tracks/TrackTitle'
import { TrackTitleFields } from '../tracks/TrackTitleFields'
import { trackTitleText } from '../tracks/untitledTrack'
import './import-track-target.css'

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

  const title = trackTitleText(track) || `Track ${index + 1}`
  const status = trackRowStatus(track)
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
          <strong>
            {track.title ? (
              <TrackTitle title={track.title} hasNoTitle={track.hasNoTitle} />
            ) : (
              title
            )}
          </strong>
          <span className="imports-track-master-status">
            <span>{trackMasterSummary(track, artists, sourceKind)}</span>
            <strong className={status.isStrong ? 'is-strong' : undefined}>
              {status.label}
            </strong>
          </span>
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
  onLinkTrack: (trackId: string, match: TrackMatch) => void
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
  onLinkTrack,
  onTrackArtistCreditsChange,
  onTrackModeChange,
  onTrackPatch,
  onTrackYearDraftChange,
  playback,
}: TrackDraftDetailPanelProps) {
  const usesCatalogTrack = selectedTrackMode !== 'releaseOnly'

  return (
    <div className="release-tracklist-detail imports-tracklist-detail">
      <TrackDraftDetailHeader
        playback={playback}
        selectedTrack={selectedTrack}
        sourceKind={sourceKind}
        selectedTrackIndex={selectedTrackIndex}
        onTrackPatch={onTrackPatch}
      />
      <ImportTrackTargetPicker
        isReleaseOnlyDisabled={isBound}
        key={selectedTrack.id}
        track={selectedTrack}
        trackMode={selectedTrackMode}
        onLink={(match) => onLinkTrack(selectedTrack.id, match)}
        onTrackModeChange={(trackMode) =>
          onTrackModeChange(selectedTrack.id, trackMode)
        }
      />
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
            : (selectedTrack.relativePath ?? 'File is not in this folder')}
        </p>
      </div>
      <div className="imports-track-detail-actions">
        <ImportTrackPlayButton
          playback={playback}
          track={selectedTrack}
          trackLabel={trackTitleText(selectedTrack)}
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
      <TrackTitleFields
        value={selectedTrack}
        onChange={(value) => onTrackPatch(selectedTrack.id, value)}
      />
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
    (sourceKind === 'externalMetadata'
      ? 'Metadata row'
      : (track.relativePath ?? 'File is not in this folder'))
  )
}
