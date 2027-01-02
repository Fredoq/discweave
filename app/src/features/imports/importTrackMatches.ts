import type {
  ReleaseImportDraftTrack,
  ReleaseImportDraftTrackPatch,
  TrackMatch,
} from '../catalog/catalogApi'

export function formatDurationSeconds(seconds: number | null | undefined) {
  if (seconds == null) {
    return ''
  }

  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export function trackMatchBadge(match: TrackMatch) {
  if (match.match === 'exact') {
    return 'Exact'
  }

  return match.match === 'possible' ? 'Possible' : ''
}

export function trackMatchFacts(match: TrackMatch) {
  return [
    match.artists.join(', ') || 'Unknown artist',
    match.versionYear?.toString(),
    formatDurationSeconds(match.durationSeconds) || 'Unknown length',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function trackMatchRelease(match: TrackMatch) {
  if (!match.release) {
    return 'Not on any release'
  }

  const { title, position, disc, side } = match.release
  const location = [
    disc ? `disc ${disc}` : '',
    side ? `side ${side}` : '',
    `track ${position}`,
  ].filter(Boolean)
  return `On ${title}, ${location.join(', ')}`
}

export function trackMatchFile(match: TrackMatch) {
  return match.hasFile
    ? 'Its file will be linked to this release'
    : 'No file in the collection'
}

export function trackMatchReason(
  match: TrackMatch,
  track: Pick<ReleaseImportDraftTrack, 'durationSeconds'>,
) {
  const artists = match.sharedArtists.join(', ')
  const shared = match.viaAlias
    ? `Same artist under another name: ${artists}`
    : `Shared artist: ${artists}`

  switch (match.reason) {
    case 'titleAndArtists':
      return 'Title and all main artists match'
    case 'sharedArtist':
      return `Same title. ${shared}`
    case 'titleVariant':
      return `Same title, version or guests written differently. ${shared}`
    case 'noTitle':
      return `No title. Same version, ${lengthDifference(match, track)}. ${shared}`
    case 'remixerCredit':
      return `Same remixer, named in the track’s credits. ${shared}`
    default:
      return match.match === 'linked' ? 'Chosen manually' : ''
  }
}

/** The state of an import row, shown next to its artists in the track list. */
export function trackRowStatus(track: ReleaseImportDraftTrack) {
  if (track.isSkipped) {
    return { label: 'Skipped', isStrong: false }
  }
  if (track.selectedTrackId) {
    return { label: 'Linked', isStrong: true }
  }
  if (track.trackMode === 'releaseOnly') {
    return { label: 'Release-only', isStrong: false }
  }

  const exact = countMatches(track, 'exact')
  if (exact > 0) {
    return {
      label: `${exact} exact ${exact === 1 ? 'match' : 'matches'}`,
      isStrong: true,
    }
  }

  const possible = countMatches(track, 'possible')
  if (possible > 0) {
    return {
      label: `${possible} possible ${possible === 1 ? 'match' : 'matches'}`,
      isStrong: false,
    }
  }

  return { label: 'New track', isStrong: false }
}

/** Rows that still have a match to look at. */
export function countTracksWithMatches(tracks: ReleaseImportDraftTrack[]) {
  return tracks.filter(
    (track) =>
      !track.isSkipped &&
      !track.selectedTrackId &&
      track.trackMode !== 'releaseOnly' &&
      track.trackSuggestions.some(
        ({ match }) => match === 'exact' || match === 'possible',
      ),
  ).length
}

function countMatches(track: ReleaseImportDraftTrack, match: string) {
  return track.trackSuggestions.filter((item) => item.match === match).length
}

function lengthDifference(
  match: TrackMatch,
  track: Pick<ReleaseImportDraftTrack, 'durationSeconds'>,
) {
  const difference = Math.abs(
    Math.floor(match.durationSeconds ?? 0) -
      Math.floor(track.durationSeconds ?? 0),
  )
  if (difference === 0) {
    return 'same length'
  }

  return `length within ${difference} ${difference === 1 ? 'second' : 'seconds'}`
}

/**
 * The row's own title to keep when it is linked. Switching from one link to
 * another keeps the first one, unless the title was edited in between.
 */
export function titleBeforeLink(
  track: ReleaseImportDraftTrack,
): Pick<ReleaseImportDraftTrack, 'hadNoTitleBeforeLink' | 'titleBeforeLink'> {
  return track.titleBeforeLink && showsLinkedTitle(track)
    ? {
        titleBeforeLink: track.titleBeforeLink,
        hadNoTitleBeforeLink: track.hadNoTitleBeforeLink,
      }
    : {
        titleBeforeLink: track.title,
        hadNoTitleBeforeLink: Boolean(track.hasNoTitle),
      }
}

/**
 * Leaving a link brings back the row's own title unless it was edited since.
 */
export function unlinkPatch(
  track: ReleaseImportDraftTrack,
): ReleaseImportDraftTrackPatch {
  return {
    selectedTrackId: null,
    titleBeforeLink: null,
    hadNoTitleBeforeLink: false,
    ...(track.titleBeforeLink && showsLinkedTitle(track)
      ? {
          title: track.titleBeforeLink,
          hasNoTitle: Boolean(track.hadNoTitleBeforeLink),
        }
      : {}),
  }
}

function showsLinkedTitle(track: ReleaseImportDraftTrack): boolean {
  const linked = track.trackSuggestions.find(
    ({ id }) => id === track.selectedTrackId,
  )
  return linked?.name === track.title
}
