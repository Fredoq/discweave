import type { TrackDto } from '../catalog/api/catalogTypes'
import { trackReviewDuration } from './duplicateTrackReview'

const fields = ['Title', 'Duration', 'Year', 'Original recording'] as const

function scalarValues(
  track: TrackDto,
): Record<(typeof fields)[number], string> {
  return {
    Title: track.title,
    Duration: trackReviewDuration(track.durationSeconds),
    Year: track.versionYear?.toString() ?? 'Unknown year',
    'Original recording': track.isOriginal ? 'Yes' : 'Not marked',
  }
}

export function TrackMergeMetadata({
  records,
  keeperId,
  recordLabel,
}: Readonly<{
  records: TrackDto[]
  keeperId: string
  recordLabel: (id: string) => string
}>) {
  const keeper = records.find((record) => record.id === keeperId)!
  const kept = scalarValues(keeper)
  const duplicates = records.filter((record) => record.id !== keeperId)
  return (
    <section
      className="track-merge-group"
      aria-label="Metadata kept after merge"
    >
      <h4>Values after the merge</h4>
      <div className="track-merge-table-scroll">
        <table className="track-merge-table">
          <thead>
            <tr>
              <th scope="col">Record</th>
              {fields.map((field) => (
                <th key={field} scope="col">
                  {field}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="track-merge-keeper">
              <th scope="row">
                {recordLabel(keeperId)} <span>Kept</span>
              </th>
              {fields.map((field) => (
                <td key={field}>{kept[field]}</td>
              ))}
            </tr>
            {duplicates.map((record) => {
              const values = scalarValues(record)
              return (
                <tr key={record.id}>
                  <th scope="row">
                    {recordLabel(record.id)} <span>Deleted</span>
                  </th>
                  {fields.map((field) => (
                    <td key={field}>
                      {values[field] === kept[field] ? (
                        values[field]
                      ) : (
                        <del aria-label={`${values[field]}, discarded`}>
                          {values[field]}
                        </del>
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="track-merge-note">
        Crossed-out values are discarded, even where the kept record has no
        value.
      </p>
    </section>
  )
}
