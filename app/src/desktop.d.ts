import type { PlaylistSuggestionsBridge } from './features/playlists/playlistSuggestionTypes'
import type { PlaylistExportBridge } from './features/playlists/playlistExportTypes'
import type { DiscoverBridge } from './features/discover/discoverTypes'
import type { UpdateCheckResult } from './features/updates/updateCheckTypes'
import type {
  DesktopFolderScanRequest,
  DesktopImportScanMode,
} from './features/catalog/catalogApi'

type DesktopExportFormat = 'csv' | 'json'

type DesktopExportDownloadResult =
  | { cancelled: true }
  | { cancelled: false; path: string }

type LocalEditTags = {
  title?: string | null
  artists?: string[]
  album?: string | null
  albumArtists?: string[]
  trackNumber?: number | null
  date?: string | null
  year?: number | null
  genre?: string[]
  label?: string | null
  catalogNumber?: string | null
  comment?: string | null
  composer?: string[]
  producer?: string[]
  remixer?: string[]
  [customTagField: string]: string | string[] | number | null | undefined
}

type LocalEditInspectRequest = {
  localAudioFileId: string
  path: string
}

type LocalEditInspectResult = {
  path: string
  format: string
  sizeBytes: number
  lastModifiedAt: string
  tags: LocalEditTags
  technical: {
    bitDepth: number | null
    durationSeconds: number | null
    sampleRate: number | null
  }
}

type LocalEditFileRequest = {
  localAudioFileId: string
  currentPath: string
  targetPath: string
  tags?: LocalEditTags
}

type LocalEditPreviewRequest = {
  files: LocalEditFileRequest[]
}

type LocalEditIssue = {
  code: string
  message: string
  severity: 'error' | 'warning'
}

type LocalEditPreviewChange = {
  localAudioFileId: string
  currentPath: string
  targetPath: string
  format: string
  rename: boolean
  tagWritable: boolean
  tagChanges: LocalEditTags
  issues: LocalEditIssue[]
}

type LocalEditPreviewResult = {
  ok: boolean
  changes: LocalEditPreviewChange[]
}

type LocalEditApplyResult = {
  applied: boolean
  operationLogPath: string | null
  changes?: LocalEditPreviewChange[]
  failedFile?: {
    localAudioFileId: string
    currentPath?: string
    targetPath?: string
    error?: string
  } | null
  files: Array<{
    localAudioFileId: string
    path: string
    format: string
    sizeBytes: number
    lastModifiedAt: string
    contentHash: string
  }>
}

type LocalFileOpenFailureReason =
  | 'invalid-path'
  | 'missing'
  | 'not-file'
  | 'system-error'

type LocalFileOpenResult =
  | { ok: true; path: string }
  | {
      ok: false
      path?: string
      reason: LocalFileOpenFailureReason
      message: string
    }

type LocalFileOpenRequest = {
  digitalTrackFileLinkId: string
  localAudioFileId: string
  path: string
}

export type ImportFileOpenResult =
  | { ok: true; path: string }
  | {
      ok: false
      path?: string
      reason: LocalFileOpenFailureReason
      message: string
    }

export type ImportReleaseTrashRequest = {
  sourcePath: string | null
  filePaths: string[]
}

export type ImportReleaseTrashPlan = {
  planId: string
  mode: 'folder' | 'files'
  folderPath: string | null
  audioFiles: string[]
  missingFiles: string[]
  otherFileCount: number
  otherFileSamples: string[]
  foreignAudioFileCount: number
}

export type ImportReleaseTrashResult = {
  ok: boolean
  mode: ImportReleaseTrashPlan['mode']
  trashedPaths: string[]
  failedPath: string | null
  message?: string
}

export type ImportLooseFileTrashRequest = {
  groups: ImportReleaseTrashRequest[]
}

export type ImportLooseFileTrashPlan = {
  planId: string
  /** One plan per requested group, in request order. */
  groups: Omit<ImportReleaseTrashPlan, 'planId'>[]
}

export type ImportLooseFileTrashResult = {
  ok: boolean
  /** Results for the groups that were attempted, in request order. */
  groups: ImportReleaseTrashResult[]
  failedPath: string | null
  message?: string
}

export type WatchedImportFolder = {
  sourceRoot: string
  /** Import session that receives new releases; assigned by the app. */
  sessionId: string | null
  newDraftIds: string[]
  dismissed: Record<string, string>
  lastCheckedAt: string | null
}

export type WatchedFolderSnapshotFile = {
  filePath: string
  sizeBytes: number
  lastModifiedAt: string
}

declare global {
  var discweaveDesktop: Window['discweaveDesktop']

  interface Window {
    discweaveDesktop?: {
      isDesktop: true
      playlistSuggestions?: PlaylistSuggestionsBridge
      playlists?: PlaylistExportBridge
      discover?: DiscoverBridge
      updates?: {
        check: () => Promise<UpdateCheckResult>
        dismiss: (version: string) => Promise<void>
      }
      exports: {
        download: (
          format: DesktopExportFormat,
        ) => Promise<DesktopExportDownloadResult>
      }
      imports: {
        pickAndScan: (options?: {
          mode?: DesktopImportScanMode
        }) => Promise<
          | { cancelled: true }
          | { cancelled: false; scan: DesktopFolderScanRequest }
        >
        openFile?: (request: { path: string }) => Promise<ImportFileOpenResult>
        planReleaseTrash?: (
          request: ImportReleaseTrashRequest,
        ) => Promise<ImportReleaseTrashPlan>
        trashRelease?: (
          request: ImportReleaseTrashRequest & { planId: string },
        ) => Promise<ImportReleaseTrashResult>
        planLooseFileTrash?: (
          request: ImportLooseFileTrashRequest,
        ) => Promise<ImportLooseFileTrashPlan>
        trashLooseFiles?: (
          request: ImportLooseFileTrashRequest & { planId: string },
        ) => Promise<ImportLooseFileTrashResult>
        rescanSource?: (
          sourceRoot: string,
          options?: { mode?: DesktopImportScanMode },
        ) => Promise<DesktopFolderScanRequest>
        watch?: {
          list: () => Promise<WatchedImportFolder[]>
          add: (request?: { sourceRoot: string }) => Promise<
            | { cancelled: true }
            | {
                cancelled: false
                sourceRoot: string
                folders: WatchedImportFolder[]
              }
          >
          remove: (sourceRoot: string) => Promise<WatchedImportFolder[]>
          update: (
            sourceRoot: string,
            patch: Partial<Omit<WatchedImportFolder, 'sourceRoot'>>,
          ) => Promise<WatchedImportFolder[]>
          snapshot: (sourceRoot: string) => Promise<{
            sourceRoot: string
            files: WatchedFolderSnapshotFile[]
          }>
          scanFiles: (
            sourceRoot: string,
            filePaths: string[],
          ) => Promise<DesktopFolderScanRequest>
          onChanged: (listener: (sourceRoot: string) => void) => () => void
        }
      }
      localEdits?: {
        inspect: (
          request: LocalEditInspectRequest,
        ) => Promise<LocalEditInspectResult>
        preview: (
          request: LocalEditPreviewRequest,
        ) => Promise<LocalEditPreviewResult>
        apply: (
          request: LocalEditPreviewRequest,
        ) => Promise<LocalEditApplyResult>
      }
      localFiles?: {
        open: (request: LocalFileOpenRequest) => Promise<LocalFileOpenResult>
      }
    }
  }
}

export {}
