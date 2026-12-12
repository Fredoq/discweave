import { useEffect, useState } from 'react'
import type { AvailableUpdate } from './updateCheckTypes'

const dismissedVersionKey = 'discweave.updates.dismissedVersion'

function readDismissedVersion() {
  try {
    return globalThis.localStorage?.getItem(dismissedVersionKey) ?? null
  } catch {
    return null
  }
}

function storeDismissedVersion(version: string) {
  try {
    globalThis.localStorage?.setItem(dismissedVersionKey, version)
  } catch {
    // Dismissal still applies for the current window when storage fails.
  }
}

export function useAvailableUpdate() {
  const [update, setUpdate] = useState<AvailableUpdate | null>(null)

  useEffect(() => {
    const check = globalThis.discweaveDesktop?.updates?.check
    if (!check) return

    let isCurrent = true
    void check()
      .then((result) => {
        if (
          isCurrent &&
          result.status === 'update-available' &&
          readDismissedVersion() !== result.latestVersion
        ) {
          setUpdate(result)
        }
      })
      .catch(() => {
        // Update checks are best-effort and never block the app.
      })

    return () => {
      isCurrent = false
    }
  }, [])

  function dismiss() {
    if (update) storeDismissedVersion(update.latestVersion)
    setUpdate(null)
  }

  return { update, dismiss }
}
