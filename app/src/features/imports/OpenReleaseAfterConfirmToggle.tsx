import { useState } from 'react'
import {
  loadOpenReleaseAfterConfirm,
  saveOpenReleaseAfterConfirm,
} from './importLocalEdits'

/** Remembers on this device whether confirm jumps to the new release. */
export function OpenReleaseAfterConfirmToggle() {
  const [enabled, setEnabled] = useState(loadOpenReleaseAfterConfirm)

  return (
    <label className="compact-checkbox imports-open-release-toggle">
      <input
        checked={enabled}
        type="checkbox"
        onChange={(event) => {
          saveOpenReleaseAfterConfirm(event.target.checked)
          setEnabled(event.target.checked)
        }}
      />
      <span>Open release after confirm</span>
    </label>
  )
}
