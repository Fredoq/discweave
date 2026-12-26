import { useEffect, useId, useRef, useState } from 'react'
import {
  createStackRelation,
  moveStack,
} from '../catalog/api/ownedRelationsClient'
import { CatalogApiError } from '../catalog/api/httpClient'
import type { TrackDto } from '../catalog/api/catalogTypes'
import type { ReviewWorkbenchStackReview } from './reviewWorkbenchApi'
import { TrackReviewCandidate } from './TrackReviewCandidate'
import {
  initialOriginalId,
  stackActionLabel,
  stackMembersToMove,
  stackOriginals,
  type StackOriginal,
} from './trackStackReview'

type Props = Readonly<{
  records: readonly TrackDto[]
  review: ReviewWorkbenchStackReview
  sourceTrackId: string
  onBusy: (busy: boolean) => void
  onSaved: () => void
  onOpen: (kind: 'track' | 'release', id: string, title: string) => void
}>

const productTypeLabels: Readonly<Record<string, string>> = {
  remixOf: 'Remix',
  versionOf: 'Version',
}

export function TrackStackReviewForm({
  records,
  review,
  sourceTrackId,
  onBusy,
  onSaved,
  onOpen,
}: Props) {
  const groupName = useId()
  const originals = stackOriginals(review, sourceTrackId)
  const members = stackMembersToMove(review, sourceTrackId)
  const [typeCode, setTypeCode] = useState(
    review.suggestedRelationTypeCode ?? '',
  )
  const [originalId, setOriginalId] = useState(() =>
    initialOriginalId(review, originals),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)
  const pending = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const source = records.find((track) => track.id === sourceTrackId)
  const original = originals.find((item) => item.trackId === originalId)
  const typeLabel = relationTypeLabel(review, typeCode)
  const confirmLabel = stackActionLabel(
    original ? [original] : originals,
    members.length > 0,
  )
  if (!source) return null

  async function save() {
    if (!original || !typeCode || pending.current) return
    pending.current = true
    setBusy(true)
    onBusy(true)
    setError(null)
    try {
      const command = {
        sourceTrackId,
        targetRootTrackId: original.root.trackId,
        relationTypeCode: typeCode,
        markTargetAsOriginal: !original.root.isOriginal,
      }
      await (members.length > 0
        ? moveStack({
            ...command,
            memberTrackIds: members.map((member) => member.trackId),
          })
        : createStackRelation(command))
      // Refresh even if navigation unmounted the dialog during the request.
      onSaved()
    } catch (reason) {
      if (!alive.current) return
      const rejected =
        reason instanceof CatalogApiError &&
        reason.status >= 400 &&
        reason.status < 500
      setChanged(rejected)
      setError(
        rejected
          ? 'The collection changed since this review, so the stack was not saved. Refresh the queue and review it again.'
          : 'The stack could not be saved. Try again.',
      )
      setBusy(false)
      onBusy(false)
    } finally {
      pending.current = false
    }
  }

  return (
    <>
      <fieldset
        disabled={busy}
        className="duplicate-track-candidates"
        aria-label="Stack records"
      >
        <TrackReviewCandidate
          track={source}
          label={typeLabel ?? 'Version'}
          onOpen={onOpen}
        >
          {members.length > 0 ? (
            <>
              <p id={`${groupName}-members`}>
                Has its own stack. These records move with it:
              </p>
              <ul aria-labelledby={`${groupName}-members`}>
                {members.map((member) => (
                  <li key={member.trackId}>
                    {member.title}
                    {' · '}
                    {relationTypeLabel(review, member.relationTypeCode) ??
                      member.relationTypeCode}
                    {member.remixers ? ` by ${member.remixers}` : ''}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </TrackReviewCandidate>
        {originals.map(({ trackId, root }, index) => {
          const track = records.find((record) => record.id === trackId)
          const label =
            originals.length === 1 ? 'Original' : `Original ${index + 1}`
          return track ? (
            <TrackReviewCandidate
              key={trackId}
              track={track}
              label={label}
              onOpen={onOpen}
            >
              {root.trackId !== trackId ? (
                <p>
                  Already in the stack of “{root.title}”. The new record joins
                  that stack.
                </p>
              ) : null}
              <label>
                <input
                  type="radio"
                  name={`${groupName}-original`}
                  checked={originalId === trackId}
                  onChange={() => setOriginalId(trackId)}
                />{' '}
                Use {label.toLowerCase()}
              </label>
            </TrackReviewCandidate>
          ) : null
        })}
      </fieldset>
      <fieldset disabled={busy} className="track-stack-review-types">
        <legend>Add as</legend>
        {review.relationTypes.map((type) => (
          <label key={type.code}>
            <input
              type="radio"
              name={`${groupName}-type`}
              checked={typeCode === type.code}
              onChange={() => setTypeCode(type.code)}
            />{' '}
            {productTypeLabels[type.code] ?? type.name}
          </label>
        ))}
      </fieldset>
      <section
        className="duplicate-track-preview"
        aria-label="Stack preview"
        aria-live="polite"
      >
        <p>
          {original && typeLabel
            ? stackPreviewText(original, typeLabel, members.length)
            : 'Choose the original and how the record relates to it.'}
        </p>
        {error ? <p role="alert">{error}</p> : null}
        {changed ? (
          <button
            className="button button-secondary"
            type="button"
            onClick={onSaved}
          >
            Close and refresh queue
          </button>
        ) : (
          <button
            className="button button-primary"
            type="button"
            disabled={busy || !original || !typeCode}
            onClick={() => void save()}
          >
            {busy ? 'Saving…' : confirmLabel}
          </button>
        )}
      </section>
    </>
  )
}

function stackPreviewText(
  { root }: StackOriginal,
  typeLabel: string,
  memberCount: number,
) {
  const noun = memberCount === 1 ? 'record' : 'records'
  const moved =
    memberCount > 0
      ? ` together with ${memberCount} ${noun} from its own stack`
      : ''
  const text = `This record will be added as ${typeLabel} to the stack of “${root.title}”${moved}`
  return root.isOriginal
    ? `${text}.`
    : `${text}. “${root.title}” will be marked as the original recording.`
}

function relationTypeLabel(review: ReviewWorkbenchStackReview, code: string) {
  return (
    productTypeLabels[code] ??
    review.relationTypes.find((type) => type.code === code)?.name
  )
}
