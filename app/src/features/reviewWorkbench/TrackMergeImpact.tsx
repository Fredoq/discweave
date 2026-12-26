import type { TrackMergePreview } from './trackMergeApi'

export function TrackMergeCounts({
  counts,
  duplicateCount,
}: Readonly<{ counts: TrackMergePreview['counts']; duplicateCount: number }>) {
  return (
    <section
      className="track-merge-group"
      aria-label="Attached to the duplicates"
    >
      <h4>
        Attached to the {duplicateCount === 1 ? 'duplicate' : 'duplicates'}
      </h4>
      <dl className="track-merge-counts">
        {Object.entries(counts).map(([name, count]) => (
          <div
            key={name}
            className={count ? undefined : 'track-merge-count-empty'}
          >
            <dt>{countLabel(name)}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      <p className="track-merge-note">
        These move to the kept record. Matching credits, ratings and relations
        are combined.
      </p>
    </section>
  )
}

export function TrackMergeConflicts({
  conflicts,
}: Readonly<{ conflicts: TrackMergePreview['conflicts'] }>) {
  if (!conflicts.length) return null
  return (
    <div className="track-merge-conflicts" role="alert">
      <p>Merge blocked. Resolve these conflicts or select different records:</p>
      <ul>
        {conflicts.map((conflict, index) => (
          <li key={`${conflict.code}-${index}`}>{conflict.message}</li>
        ))}
      </ul>
    </div>
  )
}

function countLabel(name: string) {
  const words = name.replace(/([A-Z])/g, ' $1').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
