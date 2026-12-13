import { X } from 'lucide-react'
import type { AvailableUpdate } from './updateCheckTypes'
import { useAvailableUpdate } from './useAvailableUpdate'
import './update-banner.css'

export function UpdateBanner() {
  const { supported, update, dismiss } = useAvailableUpdate()
  if (!supported) return null

  return (
    <>
      {/* Mounted before the check resolves so screen readers announce it. */}
      <p className="visually-hidden" role="status">
        {update
          ? `DiscWeave ${update.latestVersion} is available. You are using ${update.currentVersion}.`
          : ''}
      </p>
      {update ? <UpdateNotice update={update} onDismiss={dismiss} /> : null}
    </>
  )
}

function UpdateNotice({
  update,
  onDismiss,
}: Readonly<{ update: AvailableUpdate; onDismiss: () => void }>) {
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
          onClick={onDismiss}
        >
          <X size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
    </aside>
  )
}
