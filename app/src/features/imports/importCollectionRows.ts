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
 * Sorts a tracklist that got collection tracks. Rows placed by Discogs keep their
 * positions, and a file that Discogs does not list moves past the end of its disc
 * when its position is taken.
 */
export function orderedWithCollectionRows(
  tracks: ReleaseImportDraft['tracks'],
  placedIds: ReadonlySet<string>,
): ReleaseImportDraft['tracks'] {
  const discOf = (track: ReleaseImportDraftTrack) => track.disc?.trim() ?? ''
  const included = tracks.filter((track) => !track.isSkipped)
  const taken = new Set(
    included
      .filter((track) => placedIds.has(track.id))
      .map((track) => `${discOf(track)}\u0000${track.position}`),
  )
  const lastPositions = new Map<string, number>()
  for (const track of included) {
    const disc = discOf(track)
    lastPositions.set(
      disc,
      Math.max(lastPositions.get(disc) ?? 0, track.position ?? 0),
    )
  }

  const discOrder = [...new Set(tracks.map(discOf))].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true }),
  )
  return tracks
    .map((track) => {
      const disc = discOf(track)
      const key = `${disc}\u0000${track.position}`
      if (track.isSkipped || placedIds.has(track.id)) return track
      if (track.position && !taken.has(key)) {
        taken.add(key)
        return track
      }
      const position = (lastPositions.get(disc) ?? 0) + 1
      lastPositions.set(disc, position)
      return { ...track, position }
    })
    .sort(
      (left, right) =>
        Number(left.isSkipped) - Number(right.isSkipped) ||
        discOrder.indexOf(discOf(left)) - discOrder.indexOf(discOf(right)) ||
        (left.position ?? 0) - (right.position ?? 0),
    )
}
