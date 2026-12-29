import type { LabelDiscogsRelease } from './labelDiscogsApi'
import {
  filterByMatchStatus,
  matchStatusFilters,
  type MatchStatusFilter,
} from './labelDiscogsModel'

export function LabelMatchStatusFilter({
  items,
  value,
  onChange,
}: Readonly<{
  items: LabelDiscogsRelease[]
  value: MatchStatusFilter
  onChange: (value: MatchStatusFilter) => void
}>) {
  return (
    <fieldset className="label-collection-filters label-match-filter">
      <legend className="visually-hidden">Match status</legend>
      {matchStatusFilters.map((option) => (
        <button
          key={option.value}
          type="button"
          className="view-pill"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label} ({filterByMatchStatus(items, option.value).length})
        </button>
      ))}
    </fieldset>
  )
}
