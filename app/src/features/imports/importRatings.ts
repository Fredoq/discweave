import {
  type EntityRating,
  loadRatingCriteria,
  loadRelease,
  upsertRating,
  type RatingCriterion,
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

/** Fired on window whenever the stored ratings of a draft change. */
export const draftRatingsChangedEvent = 'discweave:import-ratings-changed'

export const emptyDraftRatings: DraftRatings = { release: {}, tracks: {} }

// Keeps ratings for this session when browser storage cannot save them.
const memoryRatings = new Map<string, DraftRatings>()

// ponytail: like the staged file plan, pending ratings live in browser storage
// on this device until the release is confirmed.
export function loadDraftRatings(draftId: string): DraftRatings {
  const remembered = memoryRatings.get(draftId)
  if (remembered) {
    return remembered
  }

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
    memoryRatings.delete(draftId)
  } catch {
    // Storage can be unavailable; remember the ratings for this session.
    memoryRatings.set(draftId, ratings)
  }

  window.dispatchEvent(
    new CustomEvent(draftRatingsChangedEvent, { detail: { draftId } }),
  )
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
 * The catalog track a row links to, whose saved ratings the row starts from.
 * Confirm treats a row with a picked track and no mode as a link too.
 */
export function linkedCatalogTrackId(track: ReleaseImportDraftTrack) {
  if (track.isSkipped || !track.selectedTrackId) {
    return null
  }

  return track.trackMode === 'link' || !track.trackMode
    ? track.selectedTrackId
    : null
}

export function draftRatingSetFrom(ratings: EntityRating[]): DraftRatingSet {
  return Object.fromEntries(
    ratings.map((rating) => [
      rating.criterionId,
      {
        value: rating.value,
        standout: rating.value === 5 && rating.standout === true,
      },
    ]),
  )
}

type RatingWrite = {
  targetType: 'release' | 'track'
  targetId: string
  criterionId: string
  /** The draft track id for track ratings; null for release ratings. */
  draftTrackId: string | null
  rating: DraftRatingValue
}

export type DraftRatingsResult = {
  /** A message when some ratings could not be saved. */
  error: string | null
  /** The ratings that were written. */
  saved: DraftRatings
}

/**
 * Writes the pending ratings to the confirmed release and its catalog tracks.
 */
export async function applyDraftRatings(
  draft: ReleaseImportDraft,
  releaseId: string,
  ratings: DraftRatings,
): Promise<DraftRatingsResult> {
  const writes: RatingWrite[] = Object.entries(ratings.release).map(
    ([criterionId, rating]) => ({
      targetType: 'release',
      targetId: releaseId,
      criterionId,
      draftTrackId: null,
      rating,
    }),
  )
  let unmatched = 0

  const createCatalogTracks = draft.createCatalogTracks ?? true
  const ratedTracks = draft.tracks.filter(
    (track) =>
      canRateDraftTrack(track, createCatalogTracks) &&
      Object.keys(ratings.tracks[track.id] ?? {}).length > 0,
  )
  if (ratedTracks.length > 0) {
    const release = await loadRelease(releaseId)
    const tracklist = release?.tracklist ?? []
    for (const track of ratedTracks) {
      const trackId = catalogTrackIdFor(draft, track, tracklist)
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
          draftTrackId: track.id,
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
  const saved: DraftRatings = { release: {}, tracks: {} }
  writes.forEach((write, index) => {
    if (results[index].status !== 'fulfilled') {
      return
    }

    if (write.draftTrackId === null) {
      saved.release[write.criterionId] = write.rating
    } else {
      saved.tracks[write.draftTrackId] = {
        ...saved.tracks[write.draftTrackId],
        [write.criterionId]: write.rating,
      }
    }
  })

  const failed = writes.length - countDraftRatings(saved) + unmatched
  return { error: notSavedMessage(failed), saved }
}

/**
 * Applies the ratings saved for a draft and keeps only the ones that were not
 * written; returns an error message.
 */
export async function applyPendingDraftRatings(
  draft: ReleaseImportDraft,
  releaseId: string | null | undefined,
): Promise<string | null> {
  if (!releaseId || countDraftRatings(loadDraftRatings(draft.id)) === 0) {
    return null
  }

  try {
    await replacePlaceholderCriteria(draft.id)
    const ratings = loadDraftRatings(draft.id)
    const { error, saved } = await applyDraftRatings(draft, releaseId, ratings)
    // Re-read storage so ratings changed while saving are kept, and drop the
    // ratings of skipped and release-only rows, which have nothing to rate.
    const remaining = withoutSaved(loadDraftRatings(draft.id), saved)
    saveDraftRatings(draft.id, onlyRateableTracks(draft, remaining))
    return error
  } catch (applyError) {
    return applyError instanceof Error
      ? applyError.message
      : 'Ratings were not saved.'
  }
}

// Before the catalog loads, criteria carry placeholder ids such as
// "rating-criterion:overall", and ratings stored under them cannot be saved.
// Map those to the real criteria by code.
const placeholderPrefix = 'rating-criterion:'

export function hasPlaceholderCriteria(criteria: readonly RatingCriterion[]) {
  return criteria.some(({ id }) => id.startsWith(placeholderPrefix))
}

async function replacePlaceholderCriteria(draftId: string) {
  if (hasPlaceholderRatings(loadDraftRatings(draftId))) {
    moveRatingsToRealCriteria(draftId, await loadRatingCriteria())
  }
}

/** Moves ratings stored under placeholder criteria to the loaded criteria. */
export function moveRatingsToRealCriteria(
  draftId: string,
  criteria: readonly RatingCriterion[],
) {
  // Read storage now: ratings may have changed while the criteria loaded.
  const current = loadDraftRatings(draftId)
  if (!hasPlaceholderRatings(current)) {
    return
  }

  const idByCode = new Map(criteria.map((item) => [item.code, item.id]))
  const remap = (set: DraftRatingSet): DraftRatingSet =>
    Object.fromEntries(
      Object.entries(set).map(([id, rating]) => [
        id.startsWith(placeholderPrefix)
          ? (idByCode.get(id.slice(placeholderPrefix.length)) ?? id)
          : id,
        rating,
      ]),
    )
  saveDraftRatings(draftId, {
    release: remap(current.release),
    tracks: Object.fromEntries(
      Object.entries(current.tracks).map(([id, set]) => [id, remap(set)]),
    ),
  })
}

function hasPlaceholderRatings(ratings: DraftRatings) {
  return [ratings.release, ...Object.values(ratings.tracks)].some((set) =>
    Object.keys(set).some((id) => id.startsWith(placeholderPrefix)),
  )
}

function notSavedMessage(failed: number) {
  if (failed === 0) {
    return null
  }

  return failed === 1
    ? '1 rating was not saved.'
    : `${failed} ratings were not saved.`
}

function onlyRateableTracks(
  draft: ReleaseImportDraft,
  ratings: DraftRatings,
): DraftRatings {
  const createCatalogTracks = draft.createCatalogTracks ?? true
  const rateable = new Set(
    draft.tracks
      .filter((track) => canRateDraftTrack(track, createCatalogTracks))
      .map((track) => track.id),
  )
  return {
    release: ratings.release,
    tracks: Object.fromEntries(
      Object.entries(ratings.tracks).filter(([id]) => rateable.has(id)),
    ),
  }
}

function withoutSaved(current: DraftRatings, saved: DraftRatings) {
  const tracks: Record<string, DraftRatingSet> = {}
  for (const [draftTrackId, set] of Object.entries(current.tracks)) {
    const remaining = withoutSavedSet(set, saved.tracks[draftTrackId] ?? {})
    if (Object.keys(remaining).length > 0) {
      tracks[draftTrackId] = remaining
    }
  }

  return { release: withoutSavedSet(current.release, saved.release), tracks }
}

function withoutSavedSet(current: DraftRatingSet, saved: DraftRatingSet) {
  return Object.fromEntries(
    Object.entries(current).filter(([criterionId, rating]) => {
      const written = saved[criterionId]
      return (
        written?.value !== rating.value || written.standout !== rating.standout
      )
    }),
  )
}

// Draft tracks have no catalog id after confirm, so match the release rows by
// linked file first and by disc and position second.
function catalogTrackIdFor(
  draft: ReleaseImportDraft,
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

  const position = catalogPositionFor(draft, track)
  if (position == null) {
    return null
  }

  const byPosition = rows.filter(
    (row) =>
      row.position === position &&
      (row.disc ?? '').trim() === (track.disc ?? '').trim(),
  )
  return byPosition.length === 1 ? (byPosition[0].trackId ?? null) : null
}

// ponytail: confirm numbers external metadata tracks in draft order, counting
// every included row, release-only rows too. Confirm does not return a map
// from draft track to catalog track yet, so mirror that numbering here.
function catalogPositionFor(
  draft: ReleaseImportDraft,
  track: ReleaseImportDraftTrack,
) {
  if (track.sourceKind !== 'externalMetadata') {
    return track.position ?? null
  }

  const included = draft.tracks.filter((item) => !item.isSkipped)
  const index = included.findIndex((item) => item.id === track.id)
  return index < 0 ? null : index + 1
}

function isRecord<T>(value: unknown): value is Record<string, T> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
