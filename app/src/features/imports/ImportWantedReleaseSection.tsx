import type { ImportWantedMatch } from '../catalog/catalogApi'
import type { ImportWantedMatches } from './useImportWantedMatches'
import './import-track-target.css'

const mediumNames = {
  digital: 'Digital',
  vinyl: 'Vinyl',
  cd: 'CD',
  cassette: 'Cassette',
  other: 'Other',
} as const

/** Offers to add the files to a release that is already in Wanted. */
export function ImportWantedReleaseSection({
  disabled,
  wanted,
}: Readonly<{ disabled: boolean; wanted: ImportWantedMatches }>) {
  if (wanted.matches.length === 0) return null

  return (
    <section
      aria-label="Wanted release"
      className="release-form-section imports-release-section"
    >
      <div className="release-form-section-header">
        <div>
          <h3>Already in Wanted</h3>
          <p>
            The Wanted release keeps its details and gets these files. Tracks it
            does not have are added.
          </p>
        </div>
      </div>
      <fieldset className="import-track-target" disabled={disabled}>
        <legend className="visually-hidden">Add these files to</legend>
        <div className="import-track-target-options">
          {wanted.matches.map((match) => (
            <label className="import-track-target-option" key={match.releaseId}>
              <input
                aria-label={matchLabel(match)}
                checked={wanted.selectedId === match.releaseId}
                name="import-wanted-release"
                type="radio"
                onChange={() => wanted.select(match.releaseId)}
              />
              <span className="import-track-target-copy">
                <span>
                  <strong>{match.title}</strong>
                  {match.isSameDiscogsRelease ? (
                    <span className="import-track-match-badge is-exact">
                      Same Discogs release
                    </span>
                  ) : null}
                </span>
                <span>{matchFacts(match).join(' · ')}</span>
                <small>
                  {matchedFiles(match)} {copyChange(match)}
                </small>
              </span>
            </label>
          ))}
          <label className="import-track-target-option">
            <input
              aria-label="Separate release, Leaves the Wanted release as it is"
              checked={wanted.selectedId === null}
              name="import-wanted-release"
              type="radio"
              onChange={() => wanted.select(null)}
            />
            <span className="import-track-target-copy">
              <strong>Separate release</strong>
              <small>Leaves the Wanted release as it is</small>
            </span>
          </label>
        </div>
      </fieldset>
    </section>
  )
}

function matchLabel(match: ImportWantedMatch) {
  return [
    match.title,
    match.isSameDiscogsRelease ? 'Same Discogs release' : null,
    ...matchFacts(match),
    `${matchedFiles(match)} ${copyChange(match)}`,
  ]
    .filter(Boolean)
    .join(', ')
}

function matchFacts(match: ImportWantedMatch) {
  return [match.artistNames.join(', '), match.year].filter(Boolean)
}

function matchedFiles(match: ImportWantedMatch) {
  return `${match.matchedTrackCount} of ${match.includedTrackCount} files match its tracks.`
}

function copyChange(match: ImportWantedMatch) {
  if (match.wantedMediums.includes('digital')) {
    return 'The digital copy becomes Owned.'
  }
  const names = match.wantedMediums.map((medium) => mediumNames[medium])
  return `A digital copy is added. ${names.join(', ')} stays in Wanted.`
}
