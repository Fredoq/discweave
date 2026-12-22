import { useState, type RefObject } from 'react'
import {
  isUntitledPlaceholder,
  untitledVersionValue,
  withUntitledVersion,
  type TrackTitleValue,
} from './untitledTrack'
import './track-title.css'

type TrackTitleFieldsProps = Readonly<{
  inputRef?: RefObject<HTMLInputElement | null>
  isRequired?: boolean
  label?: string
  value: TrackTitleValue
  onChange: (value: TrackTitleValue) => void
}>

/**
 * Title input with the "No title" marker. The marker never changes the written
 * title; only typing a title or a version does.
 */
export function TrackTitleFields({
  inputRef,
  isRequired,
  label = 'Track title',
  value,
  onChange,
}: TrackTitleFieldsProps) {
  const { title, hasNoTitle } = value
  const [typedVersion, setTypedVersion] = useState<string | null>(null)

  function markTypedPlaceholder() {
    // The marker is decided after typing, so "Untitled Love" can be typed freely.
    if (hasNoTitle === undefined && isUntitledPlaceholder(title)) {
      onChange({ title, hasNoTitle: true })
    }
  }

  return (
    <div className="track-title-fields">
      <label className="settings-control">
        <span>{label}</span>
        {hasNoTitle ? (
          <input
            aria-label={label}
            className="track-title-placeholder"
            disabled
            value="Untitled"
          />
        ) : (
          <input
            aria-label={label}
            ref={inputRef}
            required={isRequired}
            value={title}
            onBlur={markTypedPlaceholder}
            onChange={(event) =>
              onChange({ title: event.target.value, hasNoTitle: undefined })
            }
          />
        )}
      </label>
      {hasNoTitle ? (
        <label className="settings-control">
          <span>Version</span>
          <input
            aria-label="Version"
            placeholder="For example, Siriusmo Remix"
            value={typedVersion ?? untitledVersionValue(title)}
            onBlur={() => setTypedVersion(null)}
            onChange={(event) => {
              setTypedVersion(event.target.value)
              onChange({
                title: withUntitledVersion(title, event.target.value),
                hasNoTitle: true,
              })
            }}
          />
        </label>
      ) : null}
      <label className="compact-checkbox track-title-marker">
        <input
          checked={Boolean(hasNoTitle)}
          type="checkbox"
          onChange={(event) =>
            onChange({
              title: title.trim() ? title : 'Untitled',
              hasNoTitle: event.target.checked,
            })
          }
        />
        <span>No title</span>
      </label>
      {hasNoTitle ? (
        <p className="track-title-hint">File names and tags keep “{title}”.</p>
      ) : null}
    </div>
  )
}
