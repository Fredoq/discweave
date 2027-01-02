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

type DiscogsTrackMappingResultProps = Readonly<{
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
}>

export function DiscogsTrackMappingResult(
  props: DiscogsTrackMappingResultProps,
) {
  switch (props.row.matchKind) {
    case 'collection':
      return <CollectionTrackResult {...props} />
    case 'unmatched':
      return <UnmatchedResult {...props} />
    case 'review':
      return <ReviewResult {...props} />
    default:
      return <MatchedResult {...props} />
  }
}

function CollectionTrackResult({
  onUndoCollectionTrack,
  row,
}: DiscogsTrackMappingResultProps) {
  const rowLabel = row.discogsTrackIndex + 1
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

function UnmatchedResult({
  collectionMatch,
  isPickerOpen,
  onSkip,
  onTogglePicker,
  onUseCollectionTrack,
  row,
}: DiscogsTrackMappingResultProps) {
  const rowLabel = row.discogsTrackIndex + 1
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
      <SkipButton row={row} onSkip={onSkip} />
    </div>
  )
}

function ReviewResult({
  currentTrack,
  isConfirmed,
  onConfirm,
  onKeep,
  onSkip,
  row,
}: DiscogsTrackMappingResultProps) {
  const fileName = currentTrack?.fileName ?? 'imported file'
  return (
    <div className="discogs-mapping-result">
      <span className="badge discogs-mapping-status">
        {isConfirmed ? 'Confirmed' : 'Needs review'}
      </span>
      <span>{row.reason}</span>
      <button
        aria-disabled={isConfirmed}
        aria-label={isConfirmed ? `Match confirmed for ${fileName}` : undefined}
        className="button button-secondary button-compact"
        type="button"
        onClick={isConfirmed ? undefined : onConfirm}
      >
        {isConfirmed ? 'Confirmed' : `Confirm match for ${fileName}`}
      </button>
      <KeepButton onKeep={onKeep} />
      <SkipButton row={row} onSkip={onSkip} />
    </div>
  )
}

function MatchedResult({
  currentTrack,
  discogsTrack,
  onKeep,
  onSkip,
  row,
}: DiscogsTrackMappingResultProps) {
  return (
    <div className="discogs-mapping-result">
      <span className="badge discogs-mapping-status">Matched</span>
      <KeepButton onKeep={onKeep} />
      <SkipButton row={row} onSkip={onSkip} />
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

function KeepButton({
  onKeep,
}: Pick<DiscogsTrackMappingResultProps, 'onKeep'>) {
  return onKeep ? (
    <button
      className="button button-secondary button-compact"
      type="button"
      onClick={onKeep}
    >
      Keep my metadata
    </button>
  ) : null
}

function SkipButton({
  onSkip,
  row,
}: Pick<DiscogsTrackMappingResultProps, 'onSkip' | 'row'>) {
  return (
    <button
      aria-label={`Skip Discogs row ${row.discogsTrackIndex + 1}`}
      className="button button-secondary button-compact"
      type="button"
      onClick={onSkip}
    >
      Skip
    </button>
  )
}
