import { untitledVersionText, type TrackTitleValue } from './untitledTrack'
import './track-title.css'

/** Shows a track title, or a muted "Untitled" for a track without one. */
export function TrackTitle({ title, hasNoTitle }: Readonly<TrackTitleValue>) {
  if (!hasNoTitle) {
    return title
  }

  const version = untitledVersionText(title)
  return (
    <>
      <em className="track-title-placeholder">Untitled</em>
      {version ? ` ${version}` : null}
    </>
  )
}
