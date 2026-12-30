import type { LabelDiscogsRelease } from './labelDiscogsApi'

export const matchLabels: Record<LabelDiscogsRelease['matchKind'], string> = {
  exact: 'Exact edition match',
  catalogNumber: 'Catalog number match',
  otherNumber: 'Same release, other number',
  possible: 'Possible match',
  unmatched: 'Unmatched',
}

export type MatchStatusFilter =
  | 'all'
  | 'needsReview'
  | LabelDiscogsRelease['matchKind']

export const matchStatusFilters: {
  value: MatchStatusFilter
  label: string
}[] = [
  { value: 'all', label: 'All' },
  { value: 'needsReview', label: 'Needs review' },
  { value: 'unmatched', label: matchLabels.unmatched },
  { value: 'possible', label: matchLabels.possible },
  { value: 'otherNumber', label: matchLabels.otherNumber },
  { value: 'catalogNumber', label: matchLabels.catalogNumber },
  { value: 'exact', label: matchLabels.exact },
]

// The collector can settle these entries: the Discogs number is added to the
// release that was found, or the match is confirmed when it is already there.
export function canAddNumber({ matchKind }: LabelDiscogsRelease) {
  return matchKind === 'otherNumber' || matchKind === 'possible'
}

// Needs review holds the entries the collector still has to decide on: no
// release was found, or a release was found under another number.
export function filterByMatchStatus(
  items: LabelDiscogsRelease[],
  filter: MatchStatusFilter,
) {
  if (filter === 'all') return items
  if (filter === 'needsReview')
    return items.filter(
      (item) => item.matchKind === 'unmatched' || canAddNumber(item),
    )
  return items.filter(({ matchKind }) => matchKind === filter)
}

const matchStatusKey = (labelId: string) =>
  `discweave.labels.${labelId}.matchStatus`

// Kept for the app session, so the filter survives a trip to Imports and back.
export function readMatchStatusFilter(labelId: string): MatchStatusFilter {
  try {
    const stored = window.sessionStorage.getItem(matchStatusKey(labelId))
    return (
      matchStatusFilters.find(({ value }) => value === stored)?.value ?? 'all'
    )
  } catch {
    return 'all'
  }
}
export function writeMatchStatusFilter(
  labelId: string,
  filter: MatchStatusFilter,
) {
  try {
    window.sessionStorage.setItem(matchStatusKey(labelId), filter)
  } catch {
    // The filter still works for the open page.
  }
}

// A search key, never a replacement for the number printed on an edition.
export function catalogSearchKey(value: string) {
  return value
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}
export function hasCatalogNumber(value: string) {
  return (
    catalogSearchKey(value).length > 0 && value.trim().toLowerCase() !== 'none'
  )
}
// Mirrors the server's matching after one release gained a number, so loaded
// pages stay in place instead of being requested from Discogs again.
export function withAddedCatalogNumber(
  items: LabelDiscogsRelease[],
  releaseId: string,
  catalogNumber: string,
  catalogNumbers: string[],
) {
  const key = catalogSearchKey(catalogNumber)
  return items.map((item): LabelDiscogsRelease => {
    if (!item.matches.some((match) => match.releaseId === releaseId))
      return item
    const matches = item.matches.map((match) =>
      match.releaseId === releaseId ? { ...match, catalogNumbers } : match,
    )
    if (canAddNumber(item) && catalogSearchKey(item.catalogNumber) === key)
      return {
        ...item,
        matchKind: 'catalogNumber',
        matches: matches.filter((match) => match.releaseId === releaseId),
      }
    return { ...item, matches }
  })
}
export function catalogRowKey(item: LabelDiscogsRelease) {
  return `${item.externalId}\u0000${item.catalogNumber}`
}
// Puts back the rows as they were and keeps the ones loaded since.
export function withPreviousRows(
  items: LabelDiscogsRelease[],
  previous: LabelDiscogsRelease[],
) {
  const rows = new Map(previous.map((item) => [catalogRowKey(item), item]))
  return items.map((item) => rows.get(catalogRowKey(item)) ?? item)
}
export function hasRecordedNumber(
  match: LabelDiscogsRelease['matches'][number],
  catalogNumber: string,
) {
  const key = catalogSearchKey(catalogNumber)
  return match.catalogNumbers.some((value) => catalogSearchKey(value) === key)
}
export function withConfirmedMatch(
  items: LabelDiscogsRelease[],
  releaseId: string,
  externalId: string,
) {
  return items.map((item): LabelDiscogsRelease => {
    if (item.externalId !== externalId || item.matchKind !== 'possible')
      return item
    const matches = item.matches.filter(
      (match) =>
        match.releaseId === releaseId &&
        hasRecordedNumber(match, item.catalogNumber),
    )
    return matches.length
      ? { ...item, matchKind: 'catalogNumber', matches }
      : item
  })
}
export function suggestedCatalogPrefix(value: string) {
  if (!hasCatalogNumber(value)) return ''
  const key = catalogSearchKey(value)
  // Keep leading numbers in brands such as 50WEAPONS; the final numeric run
  // belongs to the release number. A suffix may be edition-specific.
  const characters = [...key]
  for (let index = 1; index < characters.length; index++) {
    if (
      /\p{N}/u.test(characters[index]) &&
      /\p{L}/u.test(characters[index - 1])
    )
      return characters.slice(0, index).join('')
  }
  return ''
}
export function catalogPrefixOptions(
  items: LabelDiscogsRelease[],
  selected: string[],
) {
  const values = new Set(selected)
  for (const item of items) {
    const prefix = suggestedCatalogPrefix(item.catalogNumber)
    if (prefix) values.add(prefix)
  }
  const counts = [...values].map((prefix): [string, number] => [
    prefix,
    items.filter(
      (item) =>
        hasCatalogNumber(item.catalogNumber) &&
        catalogSearchKey(item.catalogNumber).startsWith(
          catalogSearchKey(prefix),
        ),
    ).length,
  ])
  return [...counts].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en', { numeric: true }),
  )
}
export function filterDiscogsCatalog(
  items: LabelDiscogsRelease[],
  prefixes: string[],
  query: string,
) {
  const text = query.trim().toLowerCase()
  const number = catalogSearchKey(query)
  return items
    .filter((item) => {
      const catno = catalogSearchKey(item.catalogNumber)
      const matchesPrefix =
        prefixes.length === 0 ||
        (hasCatalogNumber(item.catalogNumber) &&
          prefixes.some((prefix) => catno.startsWith(catalogSearchKey(prefix))))
      const matchesQuery =
        !text ||
        `${item.artist} ${item.title} ${item.year} ${item.format}`
          .toLowerCase()
          .includes(text) ||
        (hasCatalogNumber(item.catalogNumber) &&
          number.length > 0 &&
          catno.includes(number))
      return matchesPrefix && matchesQuery
    })
    .sort((a, b) => {
      const aHasNumber = hasCatalogNumber(a.catalogNumber)
      const bHasNumber = hasCatalogNumber(b.catalogNumber)
      if (aHasNumber !== bHasNumber) return aHasNumber ? -1 : 1
      return (
        catalogSearchKey(a.catalogNumber).localeCompare(
          catalogSearchKey(b.catalogNumber),
          'en',
          { numeric: true },
        ) ||
        a.catalogNumber.localeCompare(b.catalogNumber) ||
        a.externalId.localeCompare(b.externalId, 'en', { numeric: true })
      )
    })
}
