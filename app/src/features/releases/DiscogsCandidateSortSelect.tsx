import {
  discogsReleaseCandidateSortLabels,
  discogsReleaseCandidateSorts,
  isDiscogsReleaseCandidateSort,
  type DiscogsReleaseCandidateSort,
} from './discogsReleaseCandidateSort'

export function DiscogsCandidateSortSelect({
  value,
  onChange,
}: Readonly<{
  value: DiscogsReleaseCandidateSort
  onChange: (value: DiscogsReleaseCandidateSort) => void
}>) {
  return (
    <label className="discogs-candidate-sort">
      <span>Sort candidates</span>
      <select
        value={value}
        onChange={(event) => {
          if (isDiscogsReleaseCandidateSort(event.target.value)) {
            onChange(event.target.value)
          }
        }}
      >
        {discogsReleaseCandidateSorts.map((sort) => (
          <option key={sort} value={sort}>
            {discogsReleaseCandidateSortLabels[sort]}
          </option>
        ))}
      </select>
    </label>
  )
}
