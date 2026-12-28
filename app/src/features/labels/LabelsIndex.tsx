import { Star } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { LabelSummary } from './labelCollection'

type LabelsIndexProps = {
  /** Null while unknown: labels stay in one list without stars. */
  followedIds: ReadonlySet<string> | null
  labels: LabelSummary[]
  onSelect: (labelId: string) => void
  onToggleFollowed: (labelId: string) => void
  selectedLabelId: string | undefined
}

export function LabelsIndex({
  followedIds,
  labels,
  onSelect,
  onToggleFollowed,
  selectedLabelId,
}: Readonly<LabelsIndexProps>) {
  const container = useRef<HTMLDivElement>(null)
  const toggledLabelId = useRef('')
  const followed = labels.filter((label) => followedIds?.has(label.id))
  const others = labels.filter((label) => !followedIds?.has(label.id))

  useEffect(() => {
    // A toggled label moves to the other group, which would drop keyboard focus.
    if (!toggledLabelId.current) return
    if (document.activeElement === document.body) {
      container.current
        ?.querySelector<HTMLButtonElement>(
          `[data-follow-label="${CSS.escape(toggledLabelId.current)}"]`,
        )
        ?.focus({ preventScroll: true })
    }
    toggledLabelId.current = ''
  }, [followedIds])

  function handleToggle(labelId: string) {
    toggledLabelId.current = labelId
    onToggleFollowed(labelId)
  }

  const groupProps = {
    followedIds,
    onSelect,
    onToggleFollowed: handleToggle,
    selectedLabelId,
  }

  return (
    <div className="labels-index-list" ref={container}>
      {followed.length > 0 ? (
        <>
          <h3 id="labels-following-title">
            Following <span>{followed.length}</span>
          </h3>
          <LabelsGroup
            {...groupProps}
            headingId="labels-following-title"
            labels={followed}
          />
        </>
      ) : null}
      {followed.length > 0 && others.length > 0 ? (
        <h3 id="labels-other-title">
          All other labels <span>{others.length}</span>
        </h3>
      ) : null}
      {others.length > 0 ? (
        <LabelsGroup
          {...groupProps}
          headingId={followed.length > 0 ? 'labels-other-title' : undefined}
          labels={others}
        />
      ) : null}
    </div>
  )
}

function LabelsGroup({
  followedIds,
  headingId,
  labels,
  onSelect,
  onToggleFollowed,
  selectedLabelId,
}: Readonly<LabelsIndexProps & { headingId: string | undefined }>) {
  return (
    <ul aria-labelledby={headingId}>
      {labels.map((label) => {
        const isFollowed = followedIds?.has(label.id) ?? false
        return (
          <li key={label.id}>
            <button
              type="button"
              className="labels-index-label"
              aria-current={label.id === selectedLabelId ? 'true' : undefined}
              onClick={() => onSelect(label.id)}
            >
              <span>{label.name}</span>
              <span
                className="labels-index-count"
                aria-label={`${label.releases.length} releases`}
              >
                {label.releases.length}
              </span>
            </button>
            {followedIds ? (
              <button
                type="button"
                className="labels-index-follow"
                aria-label={`Follow ${label.name}`}
                aria-pressed={isFollowed}
                title={isFollowed ? 'Unfollow label' : 'Follow label'}
                data-follow-label={label.id}
                onClick={() => onToggleFollowed(label.id)}
              >
                <Star size={14} aria-hidden="true" />
              </button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
