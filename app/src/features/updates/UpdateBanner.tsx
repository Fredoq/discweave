import { X } from 'lucide-react'
import { useAvailableUpdate } from './useAvailableUpdate'
import './update-banner.css'

export function UpdateBanner() {
  const { update, dismiss } = useAvailableUpdate()
  if (!update) return null

  return (
    <aside className="update-banner" aria-label="App update">
      <p>
        <strong>DiscWeave {update.latestVersion} is available.</strong> You are
        using {update.currentVersion}.
      </p>
      <div className="update-banner-actions">
        <a
          className="button button-secondary"
          href={update.releaseUrl}
          rel="noreferrer"
          target="_blank"
        >
          Download
        </a>
        <button
          aria-label={`Dismiss DiscWeave ${update.latestVersion} update`}
          className="update-banner-dismiss"
          type="button"
          onClick={dismiss}
        >
          <X size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
    </aside>
  )
}
