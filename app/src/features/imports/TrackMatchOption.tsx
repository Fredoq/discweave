import type { ReleaseImportDraftTrack, TrackMatch } from '../catalog/catalogApi'
import { TrackTitle } from '../tracks/TrackTitle'
import { trackTitleText } from '../tracks/untitledTrack'
import {
  trackMatchBadge,
  trackMatchFacts,
  trackMatchFile,
  trackMatchReason,
  trackMatchRelease,
} from './importTrackMatches'

type TrackMatchOptionProps = Readonly<{
  groupName: string
  isSelected: boolean
  match: TrackMatch
  showsFile?: boolean
  track: Pick<ReleaseImportDraftTrack, 'durationSeconds'>
  onSelect: (match: TrackMatch) => void
}>

/** A collection track to choose, with what it takes to recognize it. */
export function TrackMatchOption({
  groupName,
  isSelected,
  match,
  showsFile = false,
  track,
  onSelect,
}: TrackMatchOptionProps) {
  const badge = trackMatchBadge(match)
  const facts = trackMatchFacts(match)
  const release = trackMatchRelease(match)
  const reason = trackMatchReason(match, track)
  const file = showsFile ? trackMatchFile(match) : ''
  const value = { title: match.name, hasNoTitle: match.hasNoTitle }

  return (
    <label className="import-track-target-option">
      <input
        aria-label={[trackTitleText(value), badge, facts, release, file, reason]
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
        {file ? <span>{file}</span> : null}
        {reason ? <small>{reason}</small> : null}
      </span>
    </label>
  )
}
