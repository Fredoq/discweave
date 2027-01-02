import type { ExternalSourceReference } from './externalMetadataClient'

export type EntitySuggestion = {
  id: string
  name: string
  match: string
  identityHint?: string | null
}

export type TrackMatch = {
  id: string
  name: string
  hasNoTitle: boolean
  match: 'exact' | 'possible' | 'linked' | 'search'
  reason?:
    | 'titleAndArtists'
    | 'sharedArtist'
    | 'titleVariant'
    | 'noTitle'
    | 'remixerCredit'
    | null
  sharedArtists: string[]
  viaAlias: boolean
  artists: string[]
  versionYear?: number | null
  durationSeconds?: number | null
  release?: {
    id: string
    title: string
    position: number
    disc?: string | null
    side?: string | null
  } | null
  /** A digital copy in the collection has a file for this track. */
  hasFile?: boolean
}

export type ImportIssue = {
  code: string
  message: string
  severity: string
}

export type ImportRelationSuggestionDecision =
  | 'pending'
  | 'accepted'
  | 'rejected'

export type ImportRelationSuggestionApplicationMode = 'bestEffort' | 'required'

export type ImportRelationSuggestionEndpoint = {
  kind: 'draftTrack' | 'existingTrack'
  id: string
  title?: string | null
  artistDisplay?: string | null
  versionYear?: number | null
}

export type ImportRelationSuggestionPayload = {
  source: ImportRelationSuggestionEndpoint
  target?: ImportRelationSuggestionEndpoint | null
  relationTypeCode?: string | null
}

export type ImportRelationSuggestion = {
  id: string
  draftId: string
  token: string
  confidence: number
  decision: ImportRelationSuggestionDecision
  applicationMode: ImportRelationSuggestionApplicationMode
  suggested: ImportRelationSuggestionPayload
  reviewed: ImportRelationSuggestionPayload
  targetOptions: ImportRelationSuggestionEndpoint[]
  isModified: boolean
}

export type ReleaseImportSourceKind = 'localFiles' | 'externalMetadata'

export type ReleaseImportProviderReference = {
  providerCode: string
  resourceType: string
  externalId: string
  sourceUrl: string
}

export type ReleaseImportMusicBrainzRowDto = {
  releaseMbid: string
  mediumPosition: string
  trackMbid: string
}

export type ReleaseImportDiscogsRowDto = {
  releaseId: string
  rowOrdinal: number
  position: string
  fingerprint: string
}

export type ReleaseImportSelectedOriginalBindingDto = {
  sourceTrackId: string
  draftTrackId: string
  recordingSource: ReleaseImportProviderReference | null
  releaseRoute: {
    musicBrainzRelease: ReleaseImportProviderReference | null
    discogsRelease: ReleaseImportProviderReference | null
  }
  musicBrainzRow: ReleaseImportMusicBrainzRowDto | null
  discogsRow: ReleaseImportDiscogsRowDto | null
  promoteLinkedTargetConfirmed: boolean
}

export type ReleaseImportMediumIntentDto =
  | { kind: 'digital' }
  | { kind: 'vinyl'; formatDescription: string }
  | { kind: 'cd'; discCount: number }
  | { kind: 'cassette'; tapeType: string }
  | { kind: 'other'; name: string }

export type ReleaseImportCollectionItemIntentDto =
  | {
      kind: 'newWanted' | 'newOwned'
      medium: ReleaseImportMediumIntentDto | null
    }
  | {
      kind: 'reuseExisting'
      ownedItemId: string
      expectedMedium: ReleaseImportMediumIntentDto
    }

export type ReleaseImportLocalProvenanceSelectionDto = {
  selectedReleaseId: string | null
  selectedTrackId: string | null
}

export type ReleaseImportLocalFile = {
  filePath: string
  relativePath: string
  format: string
  sizeBytes: number
  lastModifiedAt: string
  contentHash?: string | null
  codec?: string | null
  quality?: 'lossless' | 'lossy' | null
  bitrateKbps?: number | null
  sampleRateHz?: number | null
  channels?: number | null
}

type ReleaseImportDraftTrackBase = {
  id: string
  durationSeconds?: number | null
  position?: number | null
  disc?: string | null
  side?: string | null
  title: string
  hasNoTitle?: boolean
  titleBeforeLink?: string | null
  hadNoTitleBeforeLink?: boolean
  versionYear?: number | null
  hasExplicitVersionYear?: boolean
  artistNames: string[]
  artistCredits?: ReleaseImportArtistCredit[]
  inheritReleaseArtistCredits?: boolean
  artistSuggestions: EntitySuggestion[]
  trackSuggestions: TrackMatch[]
  trackMode?: ReleaseImportTrackMode
  isSkipped: boolean
  selectedTrackId?: string | null
  selectedArtistIds: string[]
  issues: ImportIssue[]
  moveHint?: ReleaseImportFileMoveHint | null
  externalSources?: ReleaseImportProviderReference[]
  isOriginal?: boolean
}

export type ReleaseImportDraftTrackPatch = Partial<ReleaseImportDraftTrackBase>

export type ReleaseImportDraftTrack =
  | (ReleaseImportDraftTrackBase & {
      sourceKind: 'localFiles'
      filePath: string
      relativePath: string
      format: string
      sizeBytes: number
      lastModifiedAt: string
      localFile: ReleaseImportLocalFile
    })
  | (ReleaseImportDraftTrackBase & {
      /** A row added to a folder import for a track whose file is not in the folder. */
      sourceKind: 'localFiles'
      filePath: null
      relativePath: null
      format: null
      sizeBytes: null
      lastModifiedAt: null
      localFile: null
    })
  | (ReleaseImportDraftTrackBase & {
      sourceKind: 'externalMetadata'
      filePath: null
      relativePath: null
      format: null
      sizeBytes: null
      lastModifiedAt: null
      localFile: null
    })

export type ReleaseImportTrackMode = 'create' | 'link' | 'releaseOnly'

export type ReleaseImportFileMoveHint = {
  previousPath?: string | null
  matchKind: string
  confidence: string
}

export type ReleaseImportArtistCredit = {
  artistId?: string | null
  name: string
  role: string
  externalSource?: ExternalSourceReference | null
}

export type ReleaseImportLabel = {
  labelId?: string | null
  name: string
  catalogNumber?: string | null
  hasNoCatalogNumber: boolean
  discogsLabelId?: string | null
}

type ReleaseImportDraftBase = {
  isRecommendedRelease?: boolean
  id: string
  status: 'needsReview' | 'ready' | 'confirmed' | 'skipped'
  title: string
  type: string
  catalogNumber?: string | null
  labelName?: string | null
  releaseDate?: string | null
  year?: number | null
  isVariousArtists: boolean
  notOnLabel: boolean
  createCatalogTracks?: boolean
  artistNames: string[]
  artistCredits?: ReleaseImportArtistCredit[]
  selectedArtistIds: string[]
  artistSuggestions: EntitySuggestion[]
  labels?: ReleaseImportLabel[]
  genres: string[]
  tags: string[]
  externalSources?: ReleaseImportProviderReference[]
  coverPath?: string | null
  issues: ImportIssue[]
  tracks: ReleaseImportDraftTrack[]
  selectedOriginalBinding?: ReleaseImportSelectedOriginalBindingDto | null
  localProvenanceSelection?: ReleaseImportLocalProvenanceSelectionDto | null
  externalReviewRevision?: number
  collectionItemIntent?: ReleaseImportCollectionItemIntentDto | null
  provenanceReleaseCandidates?: ReleaseImportProvenanceCandidateDto[]
  provenanceTrackCandidates?: ReleaseImportProvenanceCandidateDto[]
  confirmedReleaseId?: string | null
}

export type ReleaseImportProvenanceCandidateDto = {
  id: string
  title: string
}

export type ReleaseImportDraft =
  | (ReleaseImportDraftBase & {
      sourceKind: 'localFiles'
      sourcePath: string
      relativePath: string
    })
  | (ReleaseImportDraftBase & {
      sourceKind: 'externalMetadata'
      sourcePath: null
      relativePath: null
    })

export type ReleaseImportConfirmationPreflight = {
  sessionId: string
  draftId: string
  draftStatus: ReleaseImportDraft['status']
  canConfirm: boolean
  /** The Wanted release this plan adds the files to, when one was chosen. */
  wantedReleaseId?: string | null
  outcome:
    | 'newRelease'
    | 'wantedRelease'
    | 'exactDuplicate'
    | 'partialDuplicate'
    | 'blocked'
  summary: ReleaseImportConfirmationSummary
  actions: ReleaseImportConfirmationAction[]
  tracks: ReleaseImportConfirmationTrackPlan[]
  issues: ImportIssue[]
  blockingErrors: ImportIssue[]
}

/** A Wanted release that the files of an import draft probably belong to. */
export type ImportWantedMatch = {
  releaseId: string
  title: string
  artistNames: string[]
  year?: number | null
  /** Empty for a release that is in the collection, not in Wanted. */
  wantedMediums: ('digital' | 'vinyl' | 'cd' | 'cassette' | 'other')[]
  isSameDiscogsRelease: boolean
  matchedTrackCount: number
  includedTrackCount: number
  hasDigitalCopy?: boolean
}

export type ReleaseImportConfirmationSummary = {
  includedTrackCount: number
  skippedTrackCount: number
  duplicateTrackCount: number
  newReleases: number
  reusedReleases: number
  updatedReleases: number
  newTracks: number
  reusedTracks: number
  releaseOnlyTracks: number
  newDigitalOwnedItems: number
  reusedDigitalOwnedItems: number
  newLocalAudioFiles: number
  updatedLocalAudioFiles: number
  newDigitalTrackFileLinks: number
  relinkedDigitalTrackFileLinks: number
  unchangedDigitalTrackFileLinks: number
}

export type ReleaseImportConfirmationAction = {
  kind:
    | 'release'
    | 'track'
    | 'digitalOwnedItem'
    | 'wantedItem'
    | 'ownedItem'
    | 'localAudioFile'
    | 'digitalTrackFileLink'
  action: 'create' | 'reuse' | 'update' | 'relink' | 'skip' | 'releaseOnly'
  count: number
  label: string
}

export type ReleaseImportConfirmationTrackPlan = {
  draftTrackId: string
  title: string
  position?: number | null
  isSkipped: boolean
  selectedTrackId?: string | null
  trackAction: 'create' | 'reuse' | 'skip' | 'releaseOnly'
  localFileAction: 'create' | 'update' | 'skip'
  fileLinkAction: 'create' | 'relink' | 'unchanged' | 'skip'
}

export type ReleaseImportScanDiagnostic = {
  id: string
  code: string
  severity: 'info' | 'warning' | 'error'
  message: string
  filePath: string
  relativePath: string
  extension?: string | null
  sizeBytes?: number | null
  source: string
  createdAt: string
}

export type ReleaseImportScanDiagnosticSummary = {
  code: string
  severity: 'info' | 'warning' | 'error'
  count: number
}

export type ReleaseImportLooseFileCandidate = {
  id: string
  filePath: string
  relativePath: string
  format: string
  sizeBytes: number
  lastModifiedAt: string
  contentHash?: string | null
  durationSeconds?: number | null
  codec?: string | null
  quality?: 'lossless' | 'lossy' | null
  bitrateKbps?: number | null
  sampleRateHz?: number | null
  channels?: number | null
  titleHint?: string | null
  artistHints: string[]
  albumTitleHint?: string | null
  albumArtistHints: string[]
  trackNumber?: number | null
  reason: string
  decision: string
  sourceDraftId?: string | null
  sourceDraftTrackId?: string | null
  createdAt: string
  updatedAt: string
  moveHint?: ReleaseImportFileMoveHint | null
}

export type CreateLooseFileDraftRequest = {
  candidateIds: string[]
  reviewedTitle?: string | null
  reviewedArtistNames?: string[] | null
}

type ReleaseImportSessionBase = {
  id: string
  status: string
  draftCount: number
  trackCount: number
  ignoredFileCount: number
  looseFileCandidateCount: number
  createdAt: string
  updatedAt: string
  diagnostics: ReleaseImportScanDiagnostic[]
  diagnosticSummaries: ReleaseImportScanDiagnosticSummary[]
  looseFileCandidates?: ReleaseImportLooseFileCandidate[] | null
  drafts?: ReleaseImportDraft[] | null
  relationSuggestions?: ImportRelationSuggestion[] | null
  archivedAt?: string | null
}

export type ReleaseImportSession =
  | (ReleaseImportSessionBase & {
      sourceKind: 'localFiles'
      sourceRoot: string
      scanMode?: DesktopImportScanMode | null
    })
  | (ReleaseImportSessionBase & {
      sourceKind: 'externalMetadata'
      sourceRoot: null
      scanMode: null
    })

export type ImportSessionFilter =
  | 'all'
  | 'ready'
  | 'confirmed'
  | 'skipped'
  | 'hasLooseFiles'
  | 'hasWarningsOrErrors'
  | 'missingHashes'
  | 'duplicateMatches'

export type DesktopFolderScanRequest = {
  sourceRoot: string
  scanMode: DesktopImportScanMode
  files: DesktopFolderScanFileRequest[]
  ignoredFileCount: number
  diagnostics: DesktopFolderScanDiagnostic[]
}

export type DesktopImportScanMode = 'full' | 'namesOnly'

export type DesktopFolderScanFileRequest =
  | DesktopAudioScanFileRequest
  | DesktopCoverScanFileRequest

type DesktopScanFileBaseRequest = {
  filePath: string
  relativePath: string
  sizeBytes: number
  lastModifiedAt: string
}

export type DesktopFolderScanDiagnostic = {
  code: string
  severity: 'info' | 'warning' | 'error'
  message: string
  filePath: string
  relativePath: string
  extension: string
  sizeBytes: number | null
  source: string
}

export type DesktopAudioScanFileRequest = DesktopScanFileBaseRequest & {
  format: string
  contentHash: string | null
  audioMetadata: DesktopAudioMetadataRequest | null
  coverArtifact: null
}

export type DesktopCoverScanFileRequest = DesktopScanFileBaseRequest & {
  format: null
  contentHash?: null
  audioMetadata: null
  coverArtifact: DesktopCoverArtifactRequest | null
}

export type DesktopAudioMetadataRequest = {
  title?: string | null
  artists?: string[] | null
  albumTitle?: string | null
  albumArtists?: string[] | null
  catalogNumber?: string | null
  releaseDate?: string | null
  year?: number | null
  durationSeconds?: number | null
  trackNumber?: number | null
  codec?: string | null
  container?: string | null
  lossless?: boolean | null
  bitrateKbps?: number | null
  sampleRateHz?: number | null
  channels?: number | null
}

export type DesktopCoverArtifactRequest = {
  fileName: string
  extension: string
  contentType: string
  sizeBytes: number
  contentBase64: string
}
