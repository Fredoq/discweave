import { useRef, useState } from 'react'
import type { ReviewWorkbenchStackReview } from './reviewWorkbenchApi'
import { TrackReviewDialogShell } from './TrackReviewDialogShell'
import { TrackStackReviewForm } from './TrackStackReviewForm'
import {
  stackActionLabel,
  stackMembersToMove,
  stackOriginals,
} from './trackStackReview'
import { useTrackReviewRecords } from './useTrackReviewRecords'

type Props = Readonly<{
  ids: readonly string[]
  review: ReviewWorkbenchStackReview
  sourceTrackId: string
  onChanged?: () => void
  onClose: () => void
  onOpen: (kind: 'track' | 'release', id: string, title: string) => void
}>

export function TrackStackReviewDialog({
  ids,
  review,
  sourceTrackId,
  onChanged,
  onClose,
  onOpen,
}: Props) {
  const { records, error, retry } = useTrackReviewRecords(ids)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)

  function close() {
    if (!savingRef.current) onClose()
  }

  return (
    <TrackReviewDialogShell
      title={stackActionLabel(
        stackOriginals(review, sourceTrackId),
        stackMembersToMove(review, sourceTrackId).length > 0,
      )}
      closeLabel="Close"
      busy={saving}
      recordCount={ids.length}
      loading={!records && !error}
      error={error}
      onRetry={retry}
      onClose={close}
      introduction={
        <p>
          The title or the credits point to a remix or another version, not to a
          duplicate. Nothing changes until you confirm.
        </p>
      }
    >
      {records ? (
        <TrackStackReviewForm
          records={records}
          review={review}
          sourceTrackId={sourceTrackId}
          onBusy={(busy) => {
            savingRef.current = busy
            setSaving(busy)
          }}
          onSaved={() => {
            savingRef.current = false
            onChanged?.()
            onClose()
          }}
          onOpen={(kind, id, title) => {
            close()
            onOpen(kind, id, title)
          }}
        />
      ) : null}
    </TrackReviewDialogShell>
  )
}
