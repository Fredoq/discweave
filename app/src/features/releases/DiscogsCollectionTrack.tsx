import { Search } from 'lucide-react'
import { useState } from 'react'
import type {
  ExternalMetadataReleaseDraftTrackDto,
  TrackMatch,
} from '../catalog/catalogApi'
import {
  trackMatchFacts,
  trackMatchFile,
  trackMatchRelease,
} from '../imports/importTrackMatches'
import { TrackMatchOption } from '../imports/TrackMatchOption'
import { useImportTrackCandidates } from '../imports/useImportTrackCandidates'
import { TrackTitle } from '../tracks/TrackTitle'
import '../imports/import-track-target.css'

/** The collection track that a Discogs row uses instead of an imported file. */
export function DiscogsCollectionTrack({
  match,
}: Readonly<{ match: TrackMatch }>) {
  return (
    <div className="import-track-target-copy">
      <strong>
        <TrackTitle title={match.name} hasNoTitle={match.hasNoTitle} />
      </strong>
      <span>{trackMatchFacts(match)}</span>
      <span>{trackMatchRelease(match)}</span>
      <small>{trackMatchFile(match)}</small>
    </div>
  )
}

type DiscogsCollectionTrackPickerProps = Readonly<{
  discogsTrack: ExternalMetadataReleaseDraftTrackDto
  matches: readonly TrackMatch[]
  rowNumber: number
  onSelect: (match: TrackMatch) => void
}>

/** Automatic matches and a search over the collection for one Discogs row. */
export function DiscogsCollectionTrackPicker({
  discogsTrack,
  matches,
  rowNumber,
  onSelect,
}: DiscogsCollectionTrackPickerProps) {
  const [query, setQuery] = useState('')
  const search = useImportTrackCandidates(query)
  const shownIds = new Set(matches.map(({ id }) => id))
  const options = [
    ...matches,
    ...search.items.filter(({ id }) => !shownIds.has(id)),
  ]

  return (
    <fieldset className="import-track-target">
      <legend className="visually-hidden">
        Collection track for Discogs track {rowNumber}
      </legend>
      <div className="import-track-target-options">
        <div className="import-track-target-search">
          <Search aria-hidden="true" size={14} />
          <input
            aria-label={`Find a collection track for Discogs row ${rowNumber}`}
            placeholder="Find a track in the collection"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {options.map((match) => (
          <TrackMatchOption
            groupName={`discogs-collection-track-${rowNumber}`}
            isSelected={false}
            key={match.id}
            match={match}
            showsFile
            track={discogsTrack}
            onSelect={onSelect}
          />
        ))}
        {search.message && options.length === matches.length ? (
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
