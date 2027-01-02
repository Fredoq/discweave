import type {
  ExternalMetadataReleaseDraftTrackDto,
  TrackMatch,
} from '../catalog/catalogApi'
import {
  trackMatchFacts,
  trackMatchRelease,
} from '../imports/importTrackMatches'
import type {
  DiscogsCurrentTrackForMapping,
  DiscogsTrackMappingRow,
} from './discogsTrackMapping'

export function DiscogsTrackMappingResult({
  collectionMatch,
  currentTrack,
  discogsTrack,
  isConfirmed,
  isPickerOpen,
  onConfirm,
  onKeep,
  onSkip,
  onTogglePicker,
  onUndoCollectionTrack,
  onUseCollectionTrack,
  row,
}: Readonly<{
  collectionMatch: TrackMatch | undefined
  currentTrack: DiscogsCurrentTrackForMapping | undefined
  discogsTrack: ExternalMetadataReleaseDraftTrackDto | undefined
  isConfirmed: boolean
  isPickerOpen: boolean
  onConfirm: () => void
  onKeep: (() => void) | undefined
  onSkip: () => void
  onTogglePicker: () => void
  onUndoCollectionTrack: () => void
  onUseCollectionTrack: (match: TrackMatch) => void
  row: DiscogsTrackMappingRow
}>) {
  const rowLabel = row.discogsTrackIndex + 1
  if (row.matchKind === 'collection') {
    return (
      <div className="discogs-mapping-result">
        <span className="badge discogs-mapping-status">From collection</span>
        <button
          aria-label={`Undo collection track for Discogs row ${rowLabel}`}
          className="button button-secondary button-compact"
          type="button"
          onClick={onUndoCollectionTrack}
        >
          Undo
        </button>
      </div>
    )
  }

  if (row.matchKind === 'unmatched') {
    return (
      <div className="discogs-mapping-result">
        <span className="badge discogs-mapping-status">
          {collectionMatch ? 'In your collection' : 'No safe match'}
        </span>
        <span>
          {collectionMatch
            ? `${trackMatchFacts(collectionMatch)} · ${trackMatchRelease(collectionMatch)}`
            : row.reason}
        </span>
        {collectionMatch ? (
          <button
            aria-label={`Use collection track for Discogs row ${rowLabel}`}
            className="button button-secondary button-compact"
            type="button"
            onClick={() => onUseCollectionTrack(collectionMatch)}
          >
            Use collection track
          </button>
        ) : null}
        <button
          aria-expanded={isPickerOpen}
          aria-label={`Choose collection track for Discogs row ${rowLabel}`}
          className="button button-secondary button-compact"
          type="button"
          onClick={onTogglePicker}
        >
          Choose from collection
        </button>
        <button
          aria-label={`Skip Discogs row ${row.discogsTrackIndex + 1}`}
          className="button button-secondary button-compact"
          type="button"
          onClick={onSkip}
        >
          Skip
        </button>
      </div>
    )
  }

  if (row.matchKind === 'review') {
    return (
      <div className="discogs-mapping-result">
        <span className="badge discogs-mapping-status">
          {isConfirmed ? 'Confirmed' : 'Needs review'}
        </span>
        <span>{row.reason}</span>
        <button
          aria-disabled={isConfirmed}
          aria-label={
            isConfirmed
              ? `Match confirmed for ${currentTrack?.fileName ?? 'imported file'}`
              : undefined
          }
          className="button button-secondary button-compact"
          type="button"
          onClick={isConfirmed ? undefined : onConfirm}
        >
          {isConfirmed
            ? 'Confirmed'
            : `Confirm match for ${currentTrack?.fileName ?? 'imported file'}`}
        </button>
        {onKeep ? (
          <button
            className="button button-secondary button-compact"
            type="button"
            onClick={onKeep}
          >
            Keep my metadata
          </button>
        ) : null}
        <button
          aria-label={`Skip Discogs row ${row.discogsTrackIndex + 1}`}
          className="button button-secondary button-compact"
          type="button"
          onClick={onSkip}
        >
          Skip
        </button>
      </div>
    )
  }

  return (
    <div className="discogs-mapping-result">
      <span className="badge discogs-mapping-status">Matched</span>
      {onKeep ? (
        <button
          className="button button-secondary button-compact"
          type="button"
          onClick={onKeep}
        >
          Keep my metadata
        </button>
      ) : null}
      <button
        aria-label={`Skip Discogs row ${row.discogsTrackIndex + 1}`}
        className="button button-secondary button-compact"
        type="button"
        onClick={onSkip}
      >
        Skip
      </button>
      {currentTrack &&
      discogsTrack &&
      currentTrack.position !== discogsTrack.position ? (
        <span>
          Moves {currentTrack.position} → {discogsTrack.position}
        </span>
      ) : null}
    </div>
  )
}
