import { useEffect, useState } from 'react'
import type { AvailableUpdate } from './updateCheckTypes'

export function useAvailableUpdate() {
  const [update, setUpdate] = useState<AvailableUpdate | null>(null)
  const supported = Boolean(globalThis.discweaveDesktop?.updates?.check)

  useEffect(() => {
    const check = globalThis.discweaveDesktop?.updates?.check
    if (!check) return

    let isCurrent = true
    void check()
      .then((result) => {
        if (isCurrent && result.status === 'update-available') {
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
    if (update) {
      void globalThis.discweaveDesktop?.updates
        ?.dismiss(update.latestVersion)
        .catch(() => {
          // Dismissal still applies to this window when saving fails.
        })
    }
    setUpdate(null)
  }

  return { supported, update, dismiss }
}
