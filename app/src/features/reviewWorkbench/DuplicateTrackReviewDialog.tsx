import { useRef, useState } from 'react'
import type { ReviewWorkbenchStackReview } from './reviewWorkbenchApi'
import { DuplicateTrackMerge } from './DuplicateTrackMerge'
import { TrackReviewCandidate } from './TrackReviewCandidate'
import { TrackReviewDialogShell } from './TrackReviewDialogShell'
import { TrackStackReviewForm } from './TrackStackReviewForm'
import { canBecomeStackMember } from './trackStackReview'
import { useTrackReviewRecords } from './useTrackReviewRecords'

type Props = Readonly<{
  ids: readonly string[]
  stackReview?: ReviewWorkbenchStackReview | null
  onChanged?: () => void
  onClose: () => void
  onOpen: (kind: 'track' | 'release', id: string, title: string) => void
}>

export function DuplicateTrackReviewDialog({
  ids,
  stackReview,
  onClose,
  onOpen,
  onChanged,
}: Props) {
  const { records, setRecords, error, retry } = useTrackReviewRecords(ids)
  const [merging, setMerging] = useState(false)
  const mergingRef = useRef(false)
  const [keeperId, setKeeperId] = useState<string | null>(null)
  const [duplicates, setDuplicates] = useState<string[]>([])
  const [versionId, setVersionId] = useState<string | null>(null)

  function close() {
    if (!mergingRef.current) onClose()
  }

  function setBusy(busy: boolean) {
    mergingRef.current = busy
    setMerging(busy)
  }

  function finish() {
    mergingRef.current = false
    onChanged?.()
    onClose()
  }

  function open(kind: 'track' | 'release', id: string, title: string) {
    close()
    onOpen(kind, id, title)
  }

  if (stackReview && versionId) {
    return (
      <TrackReviewDialogShell
        key="version"
        title="Add a different version to a stack"
        closeLabel="Close comparison"
        busy={merging}
        recordCount={ids.length}
        loading={!records && !error}
        error={error}
        onRetry={retry}
        onClose={close}
        introduction={
          <>
            <p>
              The records stay separate and are shown together in one stack.
              Nothing changes until you confirm.
            </p>
            <button
              className="button button-secondary button-compact"
              type="button"
              disabled={merging}
              onClick={() => setVersionId(null)}
            >
              Back to comparison
            </button>
          </>
        }
      >
        {records ? (
          <TrackStackReviewForm
            records={records}
            review={stackReview}
            sourceTrackId={versionId}
            onBusy={setBusy}
            onSaved={finish}
            onOpen={open}
          />
        ) : null}
      </TrackReviewDialogShell>
    )
  }

  return (
    <TrackReviewDialogShell
      key="comparison"
      title="Compare duplicate tracks"
      closeLabel="Close comparison"
      busy={merging}
      recordCount={ids.length}
      loading={!records && !error}
      error={error}
      onRetry={retry}
      onClose={close}
      introduction={
        <>
          <p>
            These records share a title and main artist. That does not prove
            they are the same recording. Compare their releases, duration and
            credits.
          </p>
          <p className="duplicate-track-review-notice">
            Compare first, then preview the merge and explicitly confirm it.
            Nothing changes until you confirm. Choices are not saved when you
            close.
          </p>
        </>
      }
    >
      {records ? (
        <>
          <p>
            Select the record to keep, then explicitly mark its duplicates.
            Unselected records remain separate. Keeping a record does not change
            its Original recording marker.
          </p>
          <fieldset
            disabled={merging}
            className="duplicate-track-candidates"
            aria-label="Duplicate candidate records"
          >
            {records.map((track, index) => (
              <TrackReviewCandidate
                key={track.id}
                track={track}
                label={`Record ${index + 1}`}
                onOpen={open}
              >
                <label>
                  <input
                    type="radio"
                    name="duplicate-track-keeper"
                    checked={keeperId === track.id}
                    onChange={() => {
                      setKeeperId(track.id)
                      setDuplicates([])
                    }}
                  />{' '}
                  Keep record {index + 1}
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={duplicates.includes(track.id)}
                    disabled={!keeperId || keeperId === track.id}
                    onChange={(event) => {
                      const selected = event.currentTarget.checked
                      setDuplicates((values) =>
                        selected
                          ? [...values, track.id]
                          : values.filter((id) => id !== track.id),
                      )
                    }}
                  />{' '}
                  Record {index + 1} is a duplicate
                </label>
                {canBecomeStackMember(stackReview, track.id) ? (
                  <button
                    className="button button-secondary button-compact"
                    type="button"
                    onClick={() => setVersionId(track.id)}
                  >
                    Record {index + 1} is a different version
                  </button>
                ) : null}
              </TrackReviewCandidate>
            ))}
          </fieldset>
          <div className="track-merge-sections">
            <section
              className="track-merge-panel track-merge-selection"
              aria-label="Selection preview"
              aria-live="polite"
            >
              <h3>Selection preview</h3>
              {!keeperId ? (
                <p>No record selected to keep.</p>
              ) : (
                <p>
                  Keep record{' '}
                  {records.findIndex((track) => track.id === keeperId) + 1}.{' '}
                  {duplicates.length} explicitly selected{' '}
                  {duplicates.length === 1 ? 'duplicate' : 'duplicates'}.{' '}
                  {records.length - duplicates.length - 1} other records remain
                  separate.
                </p>
              )}
            </section>
            {keeperId && duplicates.length > 0 ? (
              <DuplicateTrackMerge
                key={JSON.stringify([keeperId, duplicates])}
                selection={{
                  keeperTrackId: keeperId,
                  duplicateTrackIds: duplicates,
                }}
                recordLabel={(id) =>
                  `Record ${records.findIndex((track) => track.id === id) + 1}`
                }
                onPreviewRecords={(updated) => {
                  const byId = new Map(
                    updated.map((track) => [track.id, track]),
                  )
                  setRecords(
                    (current) =>
                      current?.map((track) => byId.get(track.id) ?? track) ??
                      null,
                  )
                }}
                onBusy={setBusy}
                onMerged={finish}
                onUncertain={finish}
              />
            ) : null}
          </div>
        </>
      ) : null}
    </TrackReviewDialogShell>
  )
}
