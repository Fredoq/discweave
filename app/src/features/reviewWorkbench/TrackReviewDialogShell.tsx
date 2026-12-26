import { useEffect, useId, useRef, type ReactNode } from 'react'

type Props = Readonly<{
  title: string
  closeLabel: string
  busy: boolean
  recordCount: number
  loading: boolean
  error: string | null
  onRetry: () => void
  onClose: () => void
  introduction: ReactNode
  children: ReactNode
}>

export function TrackReviewDialogShell({
  title,
  closeLabel,
  busy,
  recordCount,
  loading,
  error,
  onRetry,
  onClose,
  introduction,
  children,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const headingId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      aria-modal="true"
      className="duplicate-track-review-dialog"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <header className="duplicate-track-review-heading">
        <h2 id={headingId}>{title}</h2>
        <button
          className="button button-secondary button-compact"
          type="button"
          disabled={busy}
          onClick={onClose}
        >
          {closeLabel}
        </button>
      </header>
      {introduction}
      {loading ? (
        <p>
          <output>Loading all {recordCount} records…</output>
        </p>
      ) : null}
      {error ? (
        <div role="alert">
          <p>{error}</p>
          <button
            className="button button-secondary button-compact"
            type="button"
            onClick={onRetry}
          >
            Retry comparison
          </button>
        </div>
      ) : null}
      {children}
    </dialog>
  )
}
