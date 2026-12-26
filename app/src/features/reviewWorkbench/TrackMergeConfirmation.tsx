export function TrackMergeConfirmation({
  duplicateCount,
  confirmed,
  ready,
  busy,
  onConfirm,
  onMerge,
}: Readonly<{
  duplicateCount: number
  confirmed: boolean
  /** Whether every other choice the merge needs has been made. */
  ready: boolean
  busy: boolean
  onConfirm: (confirmed: boolean) => void
  onMerge: () => void
}>) {
  return (
    <footer className="track-merge-footer">
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(event) => onConfirm(event.currentTarget.checked)}
        />
        <span>
          I confirm these are the same recording and want to delete the{' '}
          {duplicateCount} selected duplicate Track{' '}
          {duplicateCount === 1 ? 'record' : 'records'}.
        </span>
      </label>
      <button
        className="button button-primary"
        type="button"
        disabled={busy || !confirmed || !ready}
        onClick={onMerge}
      >
        {busy ? 'Merging…' : 'Merge selected duplicates'}
      </button>
    </footer>
  )
}
