import {
  CatalogApiError,
  assertNoCollectionIds,
  getAllPages,
  getJson,
  postEmpty,
  sendDelete,
  sendJson,
} from './httpClient'
import type {
  CreateLooseFileDraftRequest,
  DesktopFolderScanRequest,
  ExportRestoreResponse,
  ImportRelationSuggestionDecision,
  ImportRelationSuggestionPayload,
  ImportPattern,
  ImportPatternKind,
  ImportPatternRequest,
  ImportPatternTestResult,
  ImportSessionFilter,
  ImportWantedMatch,
  ReleaseDto,
  ReleaseImportArtistCredit,
  ReleaseImportConfirmationPreflight,
  ReleaseImportDraft,
  ReleaseImportMusicBrainzRowDto,
  ReleaseImportSession,
  ReleaseImportDiscogsRowDto,
  ListResponse,
  TrackMatch,
} from './catalogTypes'
import { toCreditRoleCode } from './catalogValueMappers'
import {
  fitsDesktopScanBudget,
  splitDesktopScan,
  trimCoverArtifacts,
} from './desktopScanBatches'

export async function loadImportSessions(
  options: {
    filter?: ImportSessionFilter
    includeArchived?: boolean
  } = {},
) {
  const params: Record<string, string> = {}
  if (options.filter && options.filter !== 'all') {
    params.filter = options.filter
  }
  if (options.includeArchived) {
    params.includeArchived = 'true'
  }
  return getAllPages<ReleaseImportSession>('/api/imports', params)
}

export async function getImportSession(sessionId: string) {
  return getJson<ReleaseImportSession>(`/api/imports/${sessionId}`)
}

export async function searchImportTrackCandidates(query: string) {
  const params = new URLSearchParams({ query })
  return getJson<ListResponse<TrackMatch>>(
    `/api/imports/track-candidates?${params.toString()}`,
  )
}

/** Collection tracks for each row of a tracklist, in the order of the rows. */
export async function findImportTrackMatches(request: {
  isVariousArtists: boolean
  artistCredits: ReleaseImportArtistCredit[]
  tracks: {
    title: string
    durationSeconds: number | null
    artistCredits: ReleaseImportArtistCredit[]
    inheritReleaseArtistCredits: boolean
  }[]
}) {
  return sendJson<TrackMatch[][]>('/api/imports/track-matches', 'POST', {
    ...request,
    artistCredits: importArtistCreditPayloads(request.artistCredits),
    tracks: request.tracks.map((track) => ({
      ...track,
      artistCredits: importArtistCreditPayloads(track.artistCredits),
    })),
  })
}

export async function archiveImportSession(sessionId: string) {
  return postEmpty<ReleaseImportSession>(`/api/imports/${sessionId}/archive`)
}

export async function deleteImportSession(sessionId: string) {
  return sendDelete(
    `/api/imports/${sessionId}`,
    'delete-abandoned-import-session',
  )
}

// Large scans are sent as one create request followed by appends, so each
// request body stays below the backend size limit.
export async function createDesktopFolderScan(
  request: DesktopFolderScanRequest,
) {
  const [first, ...rest] = await desktopScanBatches(request)
  const session = await sendJson<ReleaseImportSession>(
    '/api/imports/desktop-folder-scans',
    'POST',
    first,
  )
  return appendDesktopScanBatches(session, rest)
}

export type ImportFolderBaselineFile = {
  path: string
  sizeBytes: number | null
  lastModifiedAt: string | null
  localAudioFileId: string | null
}

/** A draft still in review, or a catalog release stored under the folder. */
export type ImportFolderBaselineDraft = {
  draftId: string | null
  status: 'ready' | 'needsReview' | 'confirmed'
  sourcePath: string | null
  releaseId: string | null
  title: string
  files: ImportFolderBaselineFile[]
}

export type ImportFolderBaseline = {
  sourceRoot: string
  drafts: ImportFolderBaselineDraft[]
  otherKnownPaths: string[]
}

export async function getImportFolderBaseline(sessionId: string) {
  return getJson<ImportFolderBaseline>(
    `/api/imports/${sessionId}/folder-baseline`,
  )
}

export async function appendDesktopFolderScan(
  sessionId: string,
  scan: DesktopFolderScanRequest,
  replaceDraftIds: string[] = [],
) {
  // A draft recreation must replace its drafts in one request.
  if (replaceDraftIds.length > 0) {
    return sendDesktopScanAppend(
      sessionId,
      trimCoverArtifacts(scan),
      replaceDraftIds,
    )
  }

  const [first, ...rest] = await desktopScanBatches(scan)
  const session = await sendDesktopScanAppend(sessionId, first, [])
  return appendDesktopScanBatches(session, rest)
}

// Only an oversized scan is split; it then follows the collection's active
// disc-folder templates so a multi-disc release stays in one request.
async function desktopScanBatches(scan: DesktopFolderScanRequest) {
  const trimmed = trimCoverArtifacts(scan)
  if (fitsDesktopScanBudget(trimmed)) {
    return [trimmed]
  }

  const patterns = await loadImportPatterns()
  return splitDesktopScan(scan, {
    discTemplates: patterns.items
      .filter((pattern) => pattern.kind === 'discFolder' && pattern.isActive)
      .map((pattern) => pattern.template),
  })
}

// Batches are appended one after another so each append sees the drafts the
// previous ones created.
function appendDesktopScanBatches(
  session: ReleaseImportSession,
  batches: DesktopFolderScanRequest[],
) {
  return batches.reduce<Promise<ReleaseImportSession>>(
    async (previous, batch) =>
      sendDesktopScanAppend((await previous).id, batch, []),
    Promise.resolve(session),
  )
}

function sendDesktopScanAppend(
  sessionId: string,
  scan: DesktopFolderScanRequest,
  replaceDraftIds: string[],
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/desktop-folder-scans`,
    'POST',
    { scan, replaceDraftIds },
  )
}

export async function createImportDraftFromLooseFiles(
  sessionId: string,
  request: CreateLooseFileDraftRequest,
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/loose-file-drafts`,
    'POST',
    {
      candidateIds: request.candidateIds,
      reviewedTitle: request.reviewedTitle ?? null,
      reviewedArtistNames: request.reviewedArtistNames ?? null,
    },
  )
}

export async function searchImportAttachmentReleases(search: string) {
  const term = search.trim()
  if (!term) {
    return { items: [], limit: 0, offset: 0, total: 0 }
  }

  return getAllPages<ReleaseDto>('/api/releases', { search: term })
}

export async function markLooseFilesTrashed(
  sessionId: string,
  candidateIds: string[],
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/loose-file-trash`,
    'POST',
    { candidateIds },
  )
}

export async function attachLooseFilesToRelease(
  sessionId: string,
  request: {
    releaseId: string
    mappings: Array<{
      candidateId: string
      releaseTrackId: string
      confirmRelink: boolean
    }>
  },
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/loose-file-attachments`,
    'POST',
    request,
  )
}

function importDraftUpdatePayload(draft: ReleaseImportDraft) {
  return {
    title: draft.title,
    type: draft.type,
    catalogNumber: draft.catalogNumber,
    labelName: draft.labelName,
    releaseDate: draft.releaseDate,
    year: draft.year,
    isVariousArtists: draft.isVariousArtists,
    notOnLabel: draft.notOnLabel,
    artistNames: draft.artistNames,
    artistCredits: importArtistCreditPayloads(draft.artistCredits ?? []),
    labels: draft.labels ?? [],
    selectedArtistIds: draft.selectedArtistIds,
    genres: draft.genres,
    tags: draft.tags,
    externalSources: draft.externalSources ?? [],
    selectedOriginalBinding: draft.selectedOriginalBinding ?? null,
    localProvenanceSelection: draft.localProvenanceSelection ?? null,
    externalReviewRevision: draft.externalReviewRevision ?? null,
    collectionItemIntent: draft.collectionItemIntent ?? null,
    createCatalogTracks: draft.createCatalogTracks ?? true,
    coverPath: draft.coverPath,
    tracks: draft.tracks.map((track) => {
      const hasExplicitVersionYear =
        track.sourceKind === 'localFiles' &&
        track.hasExplicitVersionYear === true
      return {
        id: track.id,
        filePath: track.filePath,
        relativePath: track.relativePath,
        isWithoutFile:
          track.sourceKind === 'localFiles' && track.filePath == null,
        position: track.position,
        disc: track.disc,
        side: track.side,
        trackMode: importDraftTrackMode(track, draft.createCatalogTracks),
        title: track.title,
        hasNoTitle: track.hasNoTitle,
        titleBeforeLink: track.titleBeforeLink ?? null,
        hadNoTitleBeforeLink: Boolean(track.hadNoTitleBeforeLink),
        durationSeconds: track.durationSeconds,
        versionYear: hasExplicitVersionYear
          ? (track.versionYear ?? null)
          : (track.versionYear ?? draft.year),
        ...(hasExplicitVersionYear ? { hasExplicitVersionYear: true } : {}),
        artistNames: track.artistNames,
        artistCredits: importArtistCreditPayloads(track.artistCredits ?? []),
        inheritReleaseArtistCredits: Boolean(track.inheritReleaseArtistCredits),
        selectedArtistIds: track.selectedArtistIds,
        selectedTrackId: track.selectedTrackId,
        isSkipped: track.isSkipped,
        externalSources: track.externalSources ?? [],
        isOriginal: Boolean(track.isOriginal),
      }
    }),
  }
}

function importDraftTrackMode(
  track: ReleaseImportDraft['tracks'][number],
  createCatalogTracks: boolean | undefined,
) {
  if (track.trackMode) {
    return track.trackMode
  }

  if (track.selectedTrackId) {
    return 'link'
  }

  return createCatalogTracks === false ? 'releaseOnly' : 'create'
}

function importArtistCreditPayloads(
  credits: NonNullable<ReleaseImportDraft['artistCredits']>,
) {
  return credits.map((credit) => ({
    ...credit,
    externalSource: credit.externalSource ?? null,
    role: toCreditRoleCode(credit.role),
  }))
}

export async function updateImportDraft(
  sessionId: string,
  draft: ReleaseImportDraft,
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/drafts/${draft.id}`,
    'PUT',
    importDraftUpdatePayload(draft),
  )
}

export type ExternalMusicBrainzBindingRebindRequest = Readonly<{
  recordingMbid: string
  musicBrainzRow: ReleaseImportMusicBrainzRowDto
  expectedReviewRevision: number
}>

export type ExternalDiscogsBindingRebindRequest = Readonly<{
  recordingMbid: string
  musicBrainzRow: ReleaseImportMusicBrainzRowDto
  discogsRoute: ReleaseImportDiscogsRowDto
  expectedReviewRevision: number
}>

export async function rebindExternalMusicBrainzBinding(
  sessionId: string,
  draftId: string,
  request: ExternalMusicBrainzBindingRebindRequest,
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/drafts/${draftId}/external-binding/rebind/musicbrainz`,
    'POST',
    request,
  )
}

export async function rebindExternalDiscogsBinding(
  sessionId: string,
  draftId: string,
  request: ExternalDiscogsBindingRebindRequest,
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/drafts/${draftId}/external-binding/rebind/discogs`,
    'POST',
    request,
  )
}

export async function attachExternalDiscogsRelease(
  sessionId: string,
  draftId: string,
  releaseId: string,
  expectedReviewRevision: number,
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/drafts/${draftId}/external-binding/attach-discogs-release`,
    'POST',
    { releaseId, expectedReviewRevision },
  )
}

export async function selectExternalReleaseProvenance(
  sessionId: string,
  draftId: string,
  releaseId: string,
  expectedReviewRevision: number,
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/drafts/${draftId}/external-provenance/releases/${releaseId}`,
    'PUT',
    { expectedReviewRevision },
  )
}

export async function selectExternalTrackProvenance(
  sessionId: string,
  draftId: string,
  trackId: string,
  expectedReviewRevision: number,
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/drafts/${draftId}/external-provenance/tracks/${trackId}`,
    'PUT',
    { expectedReviewRevision },
  )
}

export async function preflightImportDraftConfirmation(
  sessionId: string,
  draft: ReleaseImportDraft,
  wantedReleaseId?: string | null,
) {
  return sendJson<ReleaseImportConfirmationPreflight>(
    `/api/imports/${sessionId}/drafts/${draft.id}/confirmation-preflight${wantedReleaseQuery(wantedReleaseId)}`,
    'POST',
    importDraftUpdatePayload(draft),
  )
}

export async function findImportWantedMatches(
  sessionId: string,
  draft: ReleaseImportDraft,
) {
  return sendJson<ImportWantedMatch[]>(
    `/api/imports/${sessionId}/drafts/${draft.id}/wanted-matches`,
    'POST',
    importDraftUpdatePayload(draft),
  )
}

function wantedReleaseQuery(wantedReleaseId?: string | null) {
  return wantedReleaseId
    ? `?wantedReleaseId=${encodeURIComponent(wantedReleaseId)}`
    : ''
}

export async function updateImportRelationSuggestion(
  sessionId: string,
  suggestionId: string,
  request: {
    decision: ImportRelationSuggestionDecision
    reviewed: ImportRelationSuggestionPayload
  },
) {
  return sendJson<ReleaseImportSession>(
    `/api/imports/${sessionId}/relation-suggestions/${suggestionId}`,
    'PUT',
    {
      decision: request.decision,
      reviewed: {
        source: {
          kind: request.reviewed.source.kind,
          id: request.reviewed.source.id,
        },
        target: request.reviewed.target
          ? {
              kind: request.reviewed.target.kind,
              id: request.reviewed.target.id,
            }
          : null,
        relationTypeCode: request.reviewed.relationTypeCode ?? null,
      },
    },
  )
}

export async function confirmImportDraft(
  sessionId: string,
  draftId: string,
  wantedReleaseId?: string | null,
) {
  return postEmpty<ReleaseImportSession>(
    `/api/imports/${sessionId}/drafts/${draftId}/confirm${wantedReleaseQuery(wantedReleaseId)}`,
  )
}

export async function skipImportDraft(sessionId: string, draftId: string) {
  return postEmpty<ReleaseImportSession>(
    `/api/imports/${sessionId}/drafts/${draftId}/skip`,
  )
}

export async function loadImportPatterns() {
  return getAllPages<ImportPattern>('/api/settings/import-patterns')
}

export async function createImportPattern(request: ImportPatternRequest) {
  return sendJson<ImportPattern>(
    '/api/settings/import-patterns',
    'POST',
    request,
  )
}

export async function updateImportPattern(
  patternId: string,
  request: ImportPatternRequest,
) {
  return sendJson<ImportPattern>(
    `/api/settings/import-patterns/${patternId}`,
    'PUT',
    request,
  )
}

export async function deleteImportPattern(patternId: string) {
  const response = await fetch(`/api/settings/import-patterns/${patternId}`, {
    credentials: 'include',
    method: 'DELETE',
  })

  if (!response.ok) {
    throw await CatalogApiError.fromResponse(response)
  }
}

export async function testImportPattern(
  kind: ImportPatternKind,
  template: string,
  input: string,
) {
  return sendJson<ImportPatternTestResult>(
    '/api/settings/import-patterns/test',
    'POST',
    { kind, template, input },
  )
}

export async function restoreJsonSnapshot(snapshot: unknown) {
  const response = await fetch('/api/exports/json/restore', {
    body: JSON.stringify(snapshot),
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-DiscWeave-Confirm-Restore': 'restore-empty-collection',
    },
    method: 'POST',
  })

  if (!response.ok) {
    throw await CatalogApiError.fromResponse(response)
  }

  const restored = (await response.json()) as ExportRestoreResponse
  assertNoCollectionIds(restored)

  return restored
}
