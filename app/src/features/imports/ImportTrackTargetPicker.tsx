import { Search } from 'lucide-react'
import { useState } from 'react'
import type {
  ReleaseImportDraftTrack,
  ReleaseImportTrackMode,
  TrackMatch,
} from '../catalog/catalogApi'
import { TrackTitle } from '../tracks/TrackTitle'
import { trackTitleText } from '../tracks/untitledTrack'
import {
  formatDurationSeconds,
  trackMatchBadge,
  trackMatchFacts,
  trackMatchReason,
  trackMatchRelease,
} from './importTrackMatches'
import { useImportTrackCandidates } from './useImportTrackCandidates'

type ImportTrackTargetPickerProps = Readonly<{
  isReleaseOnlyDisabled: boolean
  track: ReleaseImportDraftTrack
  trackMode: ReleaseImportTrackMode
  onLink: (match: TrackMatch) => void
  onTrackModeChange: (trackMode: ReleaseImportTrackMode) => void
}>

/** One choice for an import row: a new track, a collection track, or neither. */
export function ImportTrackTargetPicker({
  isReleaseOnlyDisabled,
  track,
  trackMode,
  onLink,
  onTrackModeChange,
}: ImportTrackTargetPickerProps) {
  const [query, setQuery] = useState('')
  const search = useImportTrackCandidates(query)
  const groupName = `import-track-target-${track.id}`
  const headingId = `${groupName}-heading`
  const duration = formatDurationSeconds(track.durationSeconds)
  const linkedTrackId = trackMode === 'link' ? track.selectedTrackId : null
  const shownIds = new Set(track.trackSuggestions.map((match) => match.id))
  const searchResults = search.items.filter((match) => !shownIds.has(match.id))

  function link(match: TrackMatch) {
    onLink(match)
    setQuery('')
  }

  return (
    <fieldset className="import-track-target" aria-labelledby={headingId}>
      <div className="import-track-target-heading">
        <span id={headingId}>Add this track as</span>
        {duration ? (
          <small>
            {track.sourceKind === 'localFiles' ? 'This file' : 'This track'}:{' '}
            {duration}
          </small>
        ) : null}
      </div>
      <div className="import-track-target-options">
        <TrackModeOption
          groupName={groupName}
          hint="Creates a separate track in the collection"
          isDisabled={false}
          isSelected={trackMode === 'create'}
          title="New track"
          onSelect={() => onTrackModeChange('create')}
        />
        {track.trackSuggestions.map((match) => (
          <TrackMatchOption
            groupName={groupName}
            isSelected={match.id === linkedTrackId}
            key={match.id}
            match={match}
            track={track}
            onSelect={link}
          />
        ))}
        <TrackModeOption
          groupName={groupName}
          hint="Stays in this tracklist, not in the collection"
          isDisabled={isReleaseOnlyDisabled}
          isSelected={trackMode === 'releaseOnly'}
          title="Release-only row"
          onSelect={() => onTrackModeChange('releaseOnly')}
        />
        <div className="import-track-target-search">
          <Search aria-hidden="true" size={14} />
          <input
            aria-label="Find another track in the collection"
            placeholder="Find another track in the collection"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {searchResults.map((match) => (
          <TrackMatchOption
            groupName={groupName}
            isSelected={false}
            key={match.id}
            match={match}
            track={track}
            onSelect={link}
          />
        ))}
        {search.message && searchResults.length === 0 ? (
          <output className="import-track-target-message">
            {search.items.length > 0
              ? 'The tracks found are already listed above.'
              : search.message}
          </output>
        ) : null}
      </div>
    </fieldset>
  )
}

type TrackModeOptionProps = Readonly<{
  groupName: string
  hint: string
  isDisabled: boolean
  isSelected: boolean
  title: string
  onSelect: () => void
}>

function TrackModeOption({
  groupName,
  hint,
  isDisabled,
  isSelected,
  title,
  onSelect,
}: TrackModeOptionProps) {
  return (
    <label className="import-track-target-option">
      <input
        aria-label={`${title}, ${hint}`}
        checked={isSelected}
        disabled={isDisabled}
        name={groupName}
        type="radio"
        onChange={onSelect}
      />
      <span className="import-track-target-copy">
        <strong>{title}</strong>
        <small>{hint}</small>
      </span>
    </label>
  )
}

type TrackMatchOptionProps = Readonly<{
  groupName: string
  isSelected: boolean
  match: TrackMatch
  track: ReleaseImportDraftTrack
  onSelect: (match: TrackMatch) => void
}>

function TrackMatchOption({
  groupName,
  isSelected,
  match,
  track,
  onSelect,
}: TrackMatchOptionProps) {
  const badge = trackMatchBadge(match)
  const facts = trackMatchFacts(match)
  const release = trackMatchRelease(match)
  const reason = trackMatchReason(match, track)
  const value = { title: match.name, hasNoTitle: match.hasNoTitle }

  return (
    <label className="import-track-target-option">
      <input
        aria-label={[trackTitleText(value), badge, facts, release, reason]
          .filter(Boolean)
          .join(', ')}
        checked={isSelected}
        name={groupName}
        type="radio"
        onChange={() => onSelect(match)}
      />
      <span className="import-track-target-copy">
        <strong>
          <TrackTitle {...value} />
          {badge ? (
            <span className={`import-track-match-badge is-${match.match}`}>
              {badge}
            </span>
          ) : null}
        </strong>
        <span>{facts}</span>
        {release ? <span>{release}</span> : null}
        {reason ? <small>{reason}</small> : null}
      </span>
    </label>
  )
}
