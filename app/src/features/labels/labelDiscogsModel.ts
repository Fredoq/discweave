import type { LabelDiscogsRelease } from './labelDiscogsApi'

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
    if (
      item.matchKind === 'otherNumber' &&
      catalogSearchKey(item.catalogNumber) === key
    )
      return {
        ...item,
        matchKind: 'catalogNumber',
        matches: matches.filter((match) => match.releaseId === releaseId),
      }
    return { ...item, matches }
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
