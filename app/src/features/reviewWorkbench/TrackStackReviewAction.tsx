import { useMemo, useRef, useState } from 'react'
import type { ReviewWorkbenchItem } from './reviewWorkbenchApi'
import { TrackStackReviewDialog } from './TrackStackReviewDialog'
import {
  stackActionLabel,
  stackMembersToMove,
  stackOriginals,
  stackReviewTrackIds,
  stackSuggestion,
} from './trackStackReview'
import './duplicate-track-review.css'

export function TrackStackReviewAction({
  item,
  onOpenTarget,
  onChanged,
}: Readonly<{
  item: ReviewWorkbenchItem
  onChanged?: () => void
  onOpenTarget: (item: ReviewWorkbenchItem) => void
}>) {
  const suggestion = stackSuggestion(item)
  const idsKey = JSON.stringify(stackReviewTrackIds(item))
  const ids = useMemo(() => JSON.parse(idsKey) as string[], [idsKey])
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  if (!suggestion) return null
  const { review, sourceTrackId } = suggestion
  const label = stackActionLabel(
    stackOriginals(review, sourceTrackId),
    stackMembersToMove(review, sourceTrackId).length > 0,
  )
  return (
    <>
      <button
        ref={buttonRef}
        className="button button-secondary button-compact"
        type="button"
        aria-label={`${label} ${item.title}`}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {open ? (
        <TrackStackReviewDialog
          key={idsKey}
          ids={ids}
          review={review}
          sourceTrackId={sourceTrackId}
          onChanged={onChanged}
          onClose={() => {
            setOpen(false)
            buttonRef.current?.focus()
          }}
          onOpen={(kind, id, title) =>
            onOpenTarget({
              ...item,
              targets: [{ kind, id, title }],
              navigationTarget: null,
            })
          }
        />
      ) : null}
    </>
  )
}
