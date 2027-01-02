import type {
  ReleaseImportDraft,
  ReleaseImportDraftTrack,
  TrackMatch,
} from '../catalog/catalogApi'

/** A row of a folder import for a track whose file is not in the folder. */
export function isRowWithoutFile(track: ReleaseImportDraftTrack) {
  return track.sourceKind === 'localFiles' && track.filePath == null
}

/** An empty row of a folder import that links a collection track. */
export function collectionRow(match: TrackMatch): ReleaseImportDraftTrack {
  return {
    id: crypto.randomUUID(),
    sourceKind: 'localFiles',
    filePath: null,
    relativePath: null,
    format: null,
    sizeBytes: null,
    lastModifiedAt: null,
    localFile: null,
    title: match.name,
    artistNames: [],
    artistCredits: [],
    artistSuggestions: [],
    trackSuggestions: [match],
    trackMode: 'link',
    selectedTrackId: match.id,
    selectedArtistIds: [],
    isSkipped: false,
    issues: [],
  }
}

/**
 * Confirmation applies the row to the linked track, so the row takes over what
 * the track already has and keeps the Discogs title for unlinking.
 */
export function withLinkedTrackDetails(
  track: ReleaseImportDraftTrack,
  match: TrackMatch,
): ReleaseImportDraftTrack {
  return {
    ...track,
    title: match.name,
    hasNoTitle: match.hasNoTitle,
    titleBeforeLink: track.title,
    hadNoTitleBeforeLink: Boolean(track.hasNoTitle),
    durationSeconds: match.durationSeconds ?? track.durationSeconds ?? null,
    versionYear: match.versionYear ?? null,
    hasExplicitVersionYear: true,
  }
}

/**
 * Sorts a tracklist that got collection tracks the way a release is sorted. Rows
 * placed by Discogs keep their positions, and a file that Discogs does not list
 * moves past the end of its disc and side when its position is taken.
 */
export function orderedWithCollectionRows(
  tracks: ReleaseImportDraft['tracks'],
  placedIds: ReadonlySet<string>,
): ReleaseImportDraft['tracks'] {
  const included = tracks.filter((track) => !track.isSkipped)
  const taken = new Set(
    included.filter((track) => placedIds.has(track.id)).map(positionKey),
  )
  const lastPositions = new Map<string, number>()
  for (const track of included) {
    const section = sectionKey(track)
    lastPositions.set(
      section,
      Math.max(lastPositions.get(section) ?? 0, track.position ?? 0),
    )
  }

  return tracks
    .map((track) => {
      if (track.isSkipped || placedIds.has(track.id)) return track
      const key = positionKey(track)
      if (track.position && !taken.has(key)) {
        taken.add(key)
        return track
      }
      const section = sectionKey(track)
      const position = (lastPositions.get(section) ?? 0) + 1
      lastPositions.set(section, position)
      return { ...track, position }
    })
    .sort(
      (left, right) =>
        Number(left.isSkipped) - Number(right.isSkipped) ||
        compareMarkers(left.disc, right.disc) ||
        compareMarkers(left.side, right.side) ||
        (left.position ?? 0) - (right.position ?? 0),
    )
}

/** Numbers are unique within one side of one disc. */
function sectionKey(track: ReleaseImportDraftTrack) {
  return [track.disc, track.side]
    .map((marker) => marker?.trim().toLowerCase() ?? '')
    .join('\u0000')
}

function positionKey(track: ReleaseImportDraftTrack) {
  return `${sectionKey(track)}\u0000${track.position}`
}

/** A release lists rows without a disc or side last. */
function compareMarkers(
  left: string | null | undefined,
  right: string | null | undefined,
) {
  const [first, second] = [left?.trim() ?? '', right?.trim() ?? '']
  return (
    Number(!first) - Number(!second) ||
    first.localeCompare(second, undefined, {
      numeric: true,
      sensitivity: 'base',
    })
  )
}
