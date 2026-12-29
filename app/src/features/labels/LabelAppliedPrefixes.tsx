import { X } from 'lucide-react'

export function LabelAppliedPrefixes({
  prefixes,
  pending,
  showOther,
  onApply,
  onToggleOther,
}: Readonly<{
  prefixes: string[]
  pending: boolean
  showOther: boolean
  onApply: (prefixes: string[]) => void
  onToggleOther: () => void
}>) {
  if (prefixes.length === 0) return null
  return (
    <div className="label-discogs-applied">
      <span>Prefixes:</span>
      {prefixes.map((prefix) => (
        <span className="label-prefix-chip" key={prefix}>
          {prefix}
          <button
            type="button"
            aria-label={`Remove prefix ${prefix}`}
            disabled={pending}
            onClick={() =>
              onApply(prefixes.filter((value) => value !== prefix))
            }
          >
            <X size={12} aria-hidden="true" />
          </button>
        </span>
      ))}
      <button
        type="button"
        className="label-text-button"
        disabled={pending}
        onClick={() => onApply([])}
      >
        Clear filters
      </button>
      <button
        type="button"
        className="label-text-button"
        aria-pressed={showOther}
        onClick={onToggleOther}
      >
        {showOther ? 'Hide other prefixes' : 'Show other prefixes'}
      </button>
    </div>
  )
}
