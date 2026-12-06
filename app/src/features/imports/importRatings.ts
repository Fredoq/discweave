import {
  loadRelease,
  upsertRating,
  type ReleaseImportDraft,
  type ReleaseImportDraftTrack,
  type ReleaseTracklistItemDto,
} from '../catalog/catalogApi'
import { normalizePath } from '../localFiles/localFileEditHelpers'

export type DraftRatingValue = { value: number; standout: boolean }

/** Ratings keyed by criterion id. */
export type DraftRatingSet = Record<string, DraftRatingValue>

export type DraftRatings = {
  release: DraftRatingSet
  /** Track ratings keyed by draft track id. */
  tracks: Record<string, DraftRatingSet>
}

const storageKeyPrefix = 'discweave.importRatings.'

export const emptyDraftRatings: DraftRatings = { release: {}, tracks: {} }

// ponytail: like the staged file plan, pending ratings live in browser storage
// on this device until the release is confirmed.
export function loadDraftRatings(draftId: string): DraftRatings {
  try {
    const stored = window.localStorage.getItem(storageKeyPrefix + draftId)
    const parsed = stored ? (JSON.parse(stored) as Partial<DraftRatings>) : {}
    return {
      release: isRecord(parsed.release) ? parsed.release : {},
      tracks: isRecord(parsed.tracks) ? parsed.tracks : {},
    }
  } catch {
    return emptyDraftRatings
  }
}

export function saveDraftRatings(draftId: string, ratings: DraftRatings) {
  try {
    if (countDraftRatings(ratings) === 0) {
      window.localStorage.removeItem(storageKeyPrefix + draftId)
    } else {
      window.localStorage.setItem(
        storageKeyPrefix + draftId,
        JSON.stringify(ratings),
      )
    }
  } catch {
    // Storage can be unavailable; ratings then only live in this view.
  }
}

export function countDraftRatings(ratings: DraftRatings) {
  return (
    Object.keys(ratings.release).length +
    Object.values(ratings.tracks).reduce(
      (total, set) => total + Object.keys(set).length,
      0,
    )
  )
}

/** Sets or clears one rating; a standout only exists on a 5. */
export function withDraftRating(
  set: DraftRatingSet,
  criterionId: string,
  rating: DraftRatingValue | null,
): DraftRatingSet {
  const next = { ...set }
  if (rating) {
    next[criterionId] = {
      value: rating.value,
      standout: rating.value === 5 && rating.standout,
    }
  } else {
    delete next[criterionId]
  }

  return next
}

export function canRateDraftTrack(
  track: ReleaseImportDraftTrack,
  createCatalogTracks: boolean,
) {
  const mode =
    track.trackMode ?? (createCatalogTracks ? 'create' : 'releaseOnly')
  return !track.isSkipped && mode !== 'releaseOnly'
}

/**
 * Writes the pending ratings to the confirmed release and its catalog tracks.
 * Returns a message when some ratings could not be saved.
 */
export async function applyDraftRatings(
  draft: ReleaseImportDraft,
  releaseId: string,
  ratings: DraftRatings,
): Promise<string | null> {
  const writes: Array<{
    targetType: 'release' | 'track'
    targetId: string
    criterionId: string
    rating: DraftRatingValue
  }> = Object.entries(ratings.release).map(([criterionId, rating]) => ({
    targetType: 'release',
    targetId: releaseId,
    criterionId,
    rating,
  }))
  let unmatched = 0

  const ratedTracks = draft.tracks.filter(
    (track) =>
      !track.isSkipped &&
      Object.keys(ratings.tracks[track.id] ?? {}).length > 0,
  )
  if (ratedTracks.length > 0) {
    const release = await loadRelease(releaseId)
    const tracklist = release?.tracklist ?? []
    for (const track of ratedTracks) {
      const trackId = catalogTrackIdFor(track, tracklist)
      const set = ratings.tracks[track.id] ?? {}
      if (!trackId) {
        unmatched += Object.keys(set).length
        continue
      }

      for (const [criterionId, rating] of Object.entries(set)) {
        writes.push({
          targetType: 'track',
          targetId: trackId,
          criterionId,
          rating,
        })
      }
    }
  }

  const results = await Promise.allSettled(
    writes.map((write) =>
      upsertRating(
        write.targetType,
        write.targetId,
        write.criterionId,
        write.rating.value,
        write.rating.standout,
      ),
    ),
  )
  const failed =
    results.filter((result) => result.status === 'rejected').length + unmatched
  if (failed === 0) {
    return null
  }

  return failed === 1
    ? '1 rating was not saved.'
    : `${failed} ratings were not saved.`
}

/** Applies and clears the ratings saved for a draft; returns an error message. */
export async function applyPendingDraftRatings(
  draft: ReleaseImportDraft,
  releaseId: string | null | undefined,
): Promise<string | null> {
  const ratings = loadDraftRatings(draft.id)
  if (!releaseId || countDraftRatings(ratings) === 0) {
    return null
  }

  let error: string | null
  try {
    error = await applyDraftRatings(draft, releaseId, ratings)
  } catch (applyError) {
    error =
      applyError instanceof Error
        ? applyError.message
        : 'Ratings were not saved.'
  }
  if (!error) {
    saveDraftRatings(draft.id, emptyDraftRatings)
  }

  return error
}

// Draft tracks have no catalog id after confirm, so match the release rows by
// linked file first and by disc and position second.
function catalogTrackIdFor(
  track: ReleaseImportDraftTrack,
  tracklist: ReleaseTracklistItemDto[],
) {
  const rows = tracklist.filter((row) => row.trackId && !row.isReleaseOnly)
  if (track.filePath) {
    const path = normalizePath(track.filePath)
    const byFile = rows.find((row) =>
      (row.linkedLocalFiles ?? []).some(
        (file) => normalizePath(file.path) === path,
      ),
    )
    if (byFile) {
      return byFile.trackId ?? null
    }
  }

  if (track.position == null) {
    return null
  }

  const byPosition = rows.filter(
    (row) =>
      row.position === track.position &&
      (row.disc ?? '').trim() === (track.disc ?? '').trim(),
  )
  return byPosition.length === 1 ? (byPosition[0].trackId ?? null) : null
}

function isRecord<T>(value: unknown): value is Record<string, T> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
