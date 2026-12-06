import {
  loadNamingProfiles,
  loadRelease,
  type ReleaseImportDraft,
} from '../catalog/catalogApi'
import {
  isLocalEditsAvailable,
  type LocalEditableFile,
  type LocalEditTags,
} from '../localFiles/localFileEditModel'
import {
  applyNamingProfile,
  errorMessage,
  hasTagValues,
  initialInspectionState,
  normalizePath,
  stagedLocalEdits,
  tagChangesByDraftId,
  toDraft,
} from '../localFiles/localFileEditHelpers'
import {
  partialApplyError,
  partialApplyStatus,
  reconcileCatalogFiles,
} from '../localFiles/localFileEditApplyResult'
import type {
  InspectState,
  StagedLocalEdit,
} from '../localFiles/localFileEditTypes'
import {
  effectiveDraftArtistCredits,
  effectiveDraftLabels,
} from './importHelpers'
import { applyPendingDraftRatings } from './importRatings'

export type StagedLocalEditOutcome =
  | { kind: 'applied'; releaseId: string }
  | { kind: 'failed'; releaseId: string; message: string }

const storageKeyPrefix = 'discweave.importLocalEdits.'
const autoApplyKey = 'discweave.imports.autoApplyLocalEdits'
const openReleaseKey = 'discweave.imports.openReleaseAfterConfirm'

/** Whether confirm writes the default file names and tags when no plan was saved. */
export function loadAutoApplyLocalEdits() {
  return readFlag(autoApplyKey, true)
}

export function saveAutoApplyLocalEdits(enabled: boolean) {
  writeFlag(autoApplyKey, enabled)
}

/** Whether confirm opens the new release on the Releases tab; off by default. */
export function loadOpenReleaseAfterConfirm() {
  return readFlag(openReleaseKey, false)
}

export function saveOpenReleaseAfterConfirm(enabled: boolean) {
  writeFlag(openReleaseKey, enabled)
}

// Keeps preferences for this session when browser storage cannot save them.
const memoryFlags = new Map<string, boolean>()

function readFlag(key: string, defaultValue: boolean) {
  const remembered = memoryFlags.get(key)
  if (remembered !== undefined) {
    return remembered
  }

  try {
    const stored = window.localStorage.getItem(key)
    return stored === null ? defaultValue : stored === 'on'
  } catch {
    return defaultValue
  }
}

function writeFlag(key: string, enabled: boolean) {
  try {
    window.localStorage.setItem(key, enabled ? 'on' : 'off')
    memoryFlags.delete(key)
  } catch {
    // Storage can be unavailable; remember the choice for this session.
    memoryFlags.set(key, enabled)
  }
}

// ponytail: the staged plan lives in browser storage on this device, not in the
// import session; move it to a draft column when plans must survive a reset.
export function loadStagedLocalEdits(draftId: string): StagedLocalEdit[] {
  try {
    const stored = window.localStorage.getItem(storageKeyPrefix + draftId)
    const parsed: unknown = stored ? JSON.parse(stored) : []
    return Array.isArray(parsed) ? (parsed as StagedLocalEdit[]) : []
  } catch {
    return []
  }
}

export function saveStagedLocalEdits(
  draftId: string,
  edits: StagedLocalEdit[],
) {
  try {
    if (edits.length === 0) {
      window.localStorage.removeItem(storageKeyPrefix + draftId)
    } else {
      window.localStorage.setItem(
        storageKeyPrefix + draftId,
        JSON.stringify(edits),
      )
    }
  } catch {
    // Storage can be unavailable; the plan then only lives until the editor closes.
  }
}

export function importEditableFiles(
  draft: ReleaseImportDraft,
  staged: StagedLocalEdit[],
): LocalEditableFile[] {
  const stagedByPath = new Map(
    staged.map((edit) => [normalizePath(edit.currentPath), edit]),
  )
  const releaseArtists = uniqueNames(
    effectiveDraftArtistCredits(draft).filter(isMainArtistCredit),
  )
  const label = effectiveDraftLabels(draft)[0]
  const year = draft.year ? String(draft.year) : ''
  const release = {
    title: draft.title,
    artists: releaseArtists.join(', '),
    year,
    releaseDate: draft.releaseDate ?? undefined,
    label: label?.name ?? '',
    catalogNumber: label?.catalogNumber ?? draft.catalogNumber ?? undefined,
  }

  return draft.tracks.flatMap((track) => {
    if (track.sourceKind !== 'localFiles' || track.isSkipped) {
      return []
    }

    const trackArtists = draftTrackArtists(track, releaseArtists)
    const position = track.position ? String(track.position) : ''
    const edit = stagedByPath.get(normalizePath(track.filePath))

    return [
      {
        rowId: track.id,
        localAudioFileId: '',
        title: track.title,
        position,
        disc: track.disc ?? undefined,
        trackArtists: trackArtists.join(', '),
        currentPath: track.filePath,
        targetPath: edit?.targetPath ?? track.filePath,
        release,
        tags: {
          title: track.title,
          artists: trackArtists,
          album: draft.title,
          albumArtists: releaseArtists,
          trackNumber: track.position ?? null,
          date: draft.releaseDate || year || null,
          year: draft.year ?? null,
          genre: draft.genres.slice(0, 1),
          label: release.label || null,
          catalogNumber: release.catalogNumber ?? null,
        },
        targetTags: edit?.targetTags,
      },
    ]
  })
}

/**
 * The plan the local file editor proposes before any manual change: the default
 * naming profile for paths and catalog metadata for writable tags.
 */
export async function buildDefaultLocalEdits(
  draft: ReleaseImportDraft,
): Promise<StagedLocalEdit[]> {
  const bridge = window.discweaveDesktop?.localEdits
  const files = importEditableFiles(draft, [])
  if (!bridge || files.length === 0) {
    return []
  }

  const [profiles, inspections] = await Promise.all([
    loadNamingProfiles(),
    Promise.all(
      files.map(async (file): Promise<[string, InspectState]> => {
        try {
          const result = await bridge.inspect({
            localAudioFileId: file.localAudioFileId,
            path: file.currentPath,
          })
          return [file.rowId, { status: 'loaded', result }]
        } catch (inspectError) {
          return [
            file.rowId,
            {
              status: 'failed',
              message: errorMessage(inspectError, 'File inspection failed.'),
            },
          ]
        }
      }),
    ),
  ])
  const failedFiles = files.filter((file) =>
    inspections.some(
      ([rowId, state]) => rowId === file.rowId && state.status === 'failed',
    ),
  )
  if (failedFiles.length > 0) {
    // Without current tags the plan cannot tell which tags change.
    throw new Error(
      `Could not read tags from ${failedFiles.map((file) => fileNameOf(file.currentPath)).join(', ')}.`,
    )
  }

  const profile =
    profiles.items.find((item) => item.isDefault) ?? profiles.items[0]
  const drafts = files.map(toDraft)
  // Mirrors the editor, which names files before inspections arrive.
  const named = profile
    ? applyNamingProfile(drafts, profile, initialInspectionState(drafts))
    : drafts
  const tagChanges = tagChangesByDraftId(named, Object.fromEntries(inspections))
  for (const [rowId, changes] of tagChanges) {
    tagChanges.set(rowId, withoutClearedTags(changes))
  }

  return stagedLocalEdits(named, tagChanges)
}

// The default plan only writes tags the draft has values for. Clearing tags
// the import does not model, such as comments or custom frames, is left to
// the editor.
function withoutClearedTags(changes: LocalEditTags): LocalEditTags {
  return Object.fromEntries(
    Object.entries(changes).filter(
      ([, value]) =>
        value !== null &&
        value !== undefined &&
        value !== '' &&
        !(Array.isArray(value) && value.length === 0),
    ),
  )
}

export async function applyStagedLocalEdits(
  releaseId: string,
  staged: StagedLocalEdit[],
): Promise<StagedLocalEditOutcome> {
  const bridge = window.discweaveDesktop?.localEdits
  if (!bridge) {
    return failed(releaseId, 'Local file editing is only available on desktop.')
  }

  const release = await loadRelease(releaseId)
  const fileIdsByPath = new Map(
    (release?.tracklist ?? []).flatMap((track) =>
      (track.linkedLocalFiles ?? []).map((file) => [
        normalizePath(file.path),
        file.localAudioFileId,
      ]),
    ),
  )
  const files = staged.flatMap((edit) => {
    const localAudioFileId = fileIdsByPath.get(normalizePath(edit.currentPath))
    if (!localAudioFileId) {
      return []
    }

    return [
      {
        localAudioFileId,
        currentPath: edit.currentPath,
        targetPath: edit.targetPath,
        ...(hasTagValues(edit.tagChanges) ? { tags: edit.tagChanges } : {}),
      },
    ]
  })
  if (files.length < staged.length) {
    return failed(
      releaseId,
      'Some staged files are not linked to the release. Nothing was written.',
    )
  }

  const result = await bridge.apply({ files })
  const catalogFailures = await reconcileCatalogFiles(result.files)
  if (!result.applied || catalogFailures.length > 0) {
    const status = partialApplyStatus(result, catalogFailures.length)
    const error = partialApplyError(result, catalogFailures.length)
    const issues = (result.changes ?? []).flatMap((change) =>
      change.issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => `${fileNameOf(change.currentPath)}: ${issue.message}`),
    )
    return failed(
      releaseId,
      [error, status, ...issues].filter(Boolean).join(' '),
    )
  }

  return { kind: 'applied', releaseId }
}

export function openReleaseInCatalog(releaseId: string) {
  window.history.pushState(
    {},
    '',
    `/releases?release=${encodeURIComponent(releaseId)}`,
  )
  window.dispatchEvent(new Event('discweave:navigation'))
}

// Mirrors trackArtistDisplay on the Releases tab: main artists only, then any
// credited artist, then the release artists.
function draftTrackArtists(
  track: ReleaseImportDraft['tracks'][number],
  releaseArtists: string[],
) {
  const credits =
    track.artistCredits ??
    track.artistNames.map((name) => ({ name, role: 'mainArtist' }))
  const inherited =
    track.inheritReleaseArtistCredits === false ? [] : releaseArtists
  const mainArtists = [
    ...new Set([
      ...inherited,
      ...uniqueNames(credits.filter(isMainArtistCredit)),
    ]),
  ]
  if (mainArtists.length > 0) {
    return mainArtists
  }

  const creditedArtists = uniqueNames(credits)
  return creditedArtists.length > 0 ? creditedArtists : releaseArtists
}

function isMainArtistCredit(credit: { role: string }) {
  return (
    credit.role === 'mainArtist' || credit.role.toLowerCase() === 'main artist'
  )
}

function uniqueNames(credits: readonly { name: string }[]) {
  return [
    ...new Set(credits.map((credit) => credit.name.trim()).filter(Boolean)),
  ]
}

function fileNameOf(filePath: string) {
  return filePath.split(/[\\/]/).pop() ?? filePath
}

function failed(releaseId: string, message: string): StagedLocalEditOutcome {
  return { kind: 'failed', releaseId, message }
}

// Saves pending ratings, applies the saved or default file plan, then reloads
// the catalog so it sees the renamed paths.
export async function finishConfirmedImport(
  draft: ReleaseImportDraft,
  releaseId: string,
  onCatalogChanged: () => void,
): Promise<StagedLocalEditOutcome> {
  const ratingError = await applyPendingDraftRatings(draft, releaseId)

  let outcome: StagedLocalEditOutcome = { kind: 'applied', releaseId }
  try {
    const staged = await plannedLocalEdits(draft)
    if (staged.length > 0) {
      outcome = await applyStagedLocalEdits(releaseId, staged)
    }
  } catch (error) {
    outcome = failed(
      releaseId,
      error instanceof Error ? error.message : 'Local file changes failed.',
    )
  }

  onCatalogChanged()
  if (outcome.kind === 'applied') {
    saveStagedLocalEdits(draft.id, [])
  }
  if (ratingError) {
    outcome = failed(
      releaseId,
      [outcome.kind === 'failed' ? outcome.message : '', ratingError]
        .filter(Boolean)
        .join(' '),
    )
  }
  if (outcome.kind === 'applied' && loadOpenReleaseAfterConfirm()) {
    openReleaseInCatalog(releaseId)
  }

  return outcome
}

async function plannedLocalEdits(draft: ReleaseImportDraft) {
  const staged = loadStagedLocalEdits(draft.id)
  if (
    staged.length > 0 ||
    draft.sourceKind !== 'localFiles' ||
    !isLocalEditsAvailable() ||
    !loadAutoApplyLocalEdits()
  ) {
    return staged
  }

  return buildDefaultLocalEdits(draft)
}
