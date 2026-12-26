import type { ReactNode } from 'react'
import type { TrackDto } from '../catalog/api/catalogTypes'
import { trackReviewArtist, trackReviewDuration } from './duplicateTrackReview'

type Props = Readonly<{
  track: TrackDto
  /** Names the record, such as "Record 1" or "Original". */
  label: string
  children?: ReactNode
  onOpen: (kind: 'track' | 'release', id: string, title: string) => void
}>

export function TrackReviewCandidate({
  track,
  label,
  children,
  onOpen,
}: Props) {
  return (
    <article
      className="duplicate-track-candidate"
      aria-label={`${label}: ${track.title}`}
    >
      <header>
        <h3>
          {label}: {track.title}
        </h3>
        <p>
          {trackReviewArtist(track)} ·{' '}
          {trackReviewDuration(track.durationSeconds)} ·{' '}
          {track.versionYear ?? 'Unknown year'}
        </p>
        <button
          className="button button-secondary button-compact"
          type="button"
          onClick={() => onOpen('track', track.id, track.title)}
        >
          Open {label.toLowerCase()}
        </button>
      </header>
      <dl>
        <dt>Original recording</dt>
        <dd>{track.isOriginal ? 'Yes' : 'Not marked'}</dd>
        <dt>Credits</dt>
        <dd>
          {track.credits?.length ? (
            <ul>
              {track.credits.map((credit, index) => (
                <li key={`${credit.artistId}-${index}`}>
                  {credit.artistName}:{' '}
                  {(credit.roles ?? [credit.role]).join(', ')}
                </li>
              ))}
            </ul>
          ) : (
            'No credits'
          )}
        </dd>
        <dt>Genres and tags</dt>
        <dd>{[...track.genres, ...track.tags].join(', ') || 'None'}</dd>
        <dt>Release appearances ({track.releaseAppearances?.length ?? 0})</dt>
        <dd>
          {track.releaseAppearances?.length ? (
            <ul>
              {track.releaseAppearances.map((appearance, index) => (
                <li key={`${appearance.releaseId}-${index}`}>
                  <button
                    className="duplicate-track-link"
                    type="button"
                    onClick={() =>
                      onOpen(
                        'release',
                        appearance.releaseId,
                        appearance.releaseTitle,
                      )
                    }
                  >
                    {appearance.releaseTitle}
                  </button>
                  {' · '}
                  {appearance.releaseArtist}
                  {' · '}
                  {appearance.year ?? 'Unknown year'}
                  {appearance.label ? ` · ${appearance.label}` : ''}
                  {' · '}
                  {[
                    appearance.disc,
                    appearance.side,
                    `Track ${appearance.position}`,
                  ]
                    .filter(Boolean)
                    .join(' / ')}
                </li>
              ))}
            </ul>
          ) : (
            'No release appearances'
          )}
        </dd>
        <dt>Linked files ({track.digitalFiles?.length ?? 0})</dt>
        <dd>
          {track.digitalFiles?.length ? (
            <ul>
              {track.digitalFiles.map((file) => (
                <li key={file.digitalTrackFileLinkId}>
                  {file.path}
                  {' · '}
                  {[file.format, file.codec, file.quality]
                    .filter(Boolean)
                    .join(' / ') || 'Unknown format'}
                  {' · '}
                  {trackReviewDuration(file.durationSeconds)}
                </li>
              ))}
            </ul>
          ) : (
            'No linked files'
          )}
        </dd>
      </dl>
      <div className="duplicate-track-selection">{children}</div>
    </article>
  )
}
