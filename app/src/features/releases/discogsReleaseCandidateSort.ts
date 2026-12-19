import type {
  ExternalMetadataPartialDate,
  ExternalMetadataReleaseCandidateDto,
} from '../catalog/catalogApi'

export const discogsReleaseCandidateSorts = [
  'releaseDate',
  'releaseDateDesc',
  'title',
  'artist',
  'catalogNumber',
  'discogs',
] as const

export type DiscogsReleaseCandidateSort =
  (typeof discogsReleaseCandidateSorts)[number]

export const defaultDiscogsReleaseCandidateSort: DiscogsReleaseCandidateSort =
  'releaseDate'

export const discogsReleaseCandidateSortLabels: Record<
  DiscogsReleaseCandidateSort,
  string
> = {
  releaseDate: 'Release date — oldest first',
  releaseDateDesc: 'Release date — newest first',
  title: 'Title — A to Z',
  artist: 'Artist — A to Z',
  catalogNumber: 'Catalog number — A to Z',
  discogs: 'Discogs match order',
}

export function isDiscogsReleaseCandidateSort(
  value: string,
): value is DiscogsReleaseCandidateSort {
  return (discogsReleaseCandidateSorts as readonly string[]).includes(value)
}

type Candidate = ExternalMetadataReleaseCandidateDto

// Missing month or day ranks after every known value, so within one year
// full dates come first, then year-and-month dates, then year-only dates.
const unknownPart = Number.MAX_SAFE_INTEGER

type DateKey = { year: number; month: number; day: number } | null

/**
 * Returns a sorted copy. Every order is stable and falls back to the Discogs
 * match order, so equal candidates keep the provider ranking.
 */
export function sortDiscogsReleaseCandidates<TCandidate extends Candidate>(
  candidates: readonly TCandidate[],
  sort: DiscogsReleaseCandidateSort,
): TCandidate[] {
  const indexed = candidates.map((candidate, index) => ({ candidate, index }))
  const compare = candidateComparer(sort)
  indexed.sort(
    (left, right) =>
      compare(left.candidate, right.candidate) || left.index - right.index,
  )
  return indexed.map(({ candidate }) => candidate)
}

function candidateComparer(
  sort: DiscogsReleaseCandidateSort,
): (left: Candidate, right: Candidate) => number {
  switch (sort) {
    case 'releaseDate':
      return (left, right) => compareDates(left, right, 'asc')
    case 'releaseDateDesc':
      return (left, right) => compareDates(left, right, 'desc')
    case 'title':
      return (left, right) =>
        compareText(left.title, right.title) || compareDates(left, right, 'asc')
    case 'artist':
      return (left, right) =>
        compareText(left.artists.join(', '), right.artists.join(', ')) ||
        compareDates(left, right, 'asc')
    case 'catalogNumber':
      return (left, right) =>
        compareText(left.catalogNumber, right.catalogNumber) ||
        compareDates(left, right, 'asc')
    case 'discogs':
      return () => 0
  }
}

/** Formats the most precise known release date as YYYY, YYYY-MM or YYYY-MM-DD. */
export function discogsCandidateReleaseDateLabel(
  candidate: Candidate,
): string | null {
  const key = releaseDateKey(candidate)
  if (!key) {
    return null
  }

  const parts = [String(key.year).padStart(4, '0')]
  if (key.month !== unknownPart) {
    parts.push(String(key.month).padStart(2, '0'))
    if (key.day !== unknownPart) {
      parts.push(String(key.day).padStart(2, '0'))
    }
  }
  return parts.join('-')
}

function compareDates(
  left: Candidate,
  right: Candidate,
  direction: 'asc' | 'desc',
): number {
  const leftKey = releaseDateKey(left)
  const rightKey = releaseDateKey(right)
  if (!leftKey || !rightKey) {
    // Candidates without any date always go last.
    return Number(!leftKey) - Number(!rightKey)
  }

  if (leftKey.year !== rightKey.year) {
    const byYear = leftKey.year - rightKey.year
    return direction === 'asc' ? byYear : -byYear
  }

  // Within one year a more precise date always ranks before a vaguer one in
  // both directions; only known parts follow the chosen direction.
  return (
    comparePart(leftKey.month, rightKey.month, direction) ||
    comparePart(leftKey.day, rightKey.day, direction)
  )
}

function comparePart(
  left: number,
  right: number,
  direction: 'asc' | 'desc',
): number {
  if (left === right) {
    return 0
  }
  if (left === unknownPart || right === unknownPart) {
    return left === unknownPart ? 1 : -1
  }
  return direction === 'asc' ? left - right : right - left
}

function releaseDateKey(candidate: Candidate): DateKey {
  const evidence = candidate.releaseDateEvidence
  if (evidence) {
    return dateKeyFromEvidence(evidence)
  }

  return typeof candidate.year === 'number' && candidate.year > 0
    ? { year: candidate.year, month: unknownPart, day: unknownPart }
    : null
}

function dateKeyFromEvidence(evidence: ExternalMetadataPartialDate): DateKey {
  switch (evidence.kind) {
    case 'fullDate':
      return { year: evidence.year, month: evidence.month, day: evidence.day }
    case 'yearMonth':
      return { year: evidence.year, month: evidence.month, day: unknownPart }
    case 'year':
      return { year: evidence.year, month: unknownPart, day: unknownPart }
  }
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
})

function compareText(
  left: string | null | undefined,
  right: string | null | undefined,
): number {
  const leftText = left?.trim() ?? ''
  const rightText = right?.trim() ?? ''
  if (!leftText || !rightText) {
    // Empty values go last.
    return Number(!leftText) - Number(!rightText)
  }
  return collator.compare(leftText, rightText)
}
