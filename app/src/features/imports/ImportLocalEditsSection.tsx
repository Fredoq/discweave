import { FileAudio, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReleaseImportDraft } from '../catalog/catalogApi'
import { LocalFileEditPanel } from '../localFiles/LocalFileEditPanel'
import {
  isLocalEditsAvailable,
  type LocalEditableFile,
} from '../localFiles/localFileEditModel'
import { hasTagValues, normalizePath } from '../localFiles/localFileEditHelpers'
import type { StagedLocalEdit } from '../localFiles/localFileEditTypes'
import {
  buildDefaultLocalEdits,
  importEditableFiles,
  loadAutoApplyLocalEdits,
  saveAutoApplyLocalEdits,
  loadStagedLocalEdits,
  openReleaseInCatalog,
  saveStagedLocalEdits,
  type StagedLocalEditOutcome,
} from './importLocalEdits'

export function ImportLocalEditsSection({
  draft,
}: Readonly<{ draft: ReleaseImportDraft }>) {
  const [staged, setStaged] = useState<StagedLocalEdit[]>(() =>
    loadStagedLocalEdits(draft.id),
  )
  const [autoApply, setAutoApply] = useState(loadAutoApplyLocalEdits)
  const [files, setFiles] = useState<LocalEditableFile[] | null>(null)
  const preview = useDefaultPlanPreview(
    draft,
    autoApply && staged.length === 0 && files === null,
  )

  if (
    draft.sourceKind !== 'localFiles' ||
    draft.status === 'confirmed' ||
    !isLocalEditsAvailable()
  ) {
    return null
  }

  function stage(edits: StagedLocalEdit[]) {
    saveStagedLocalEdits(draft.id, edits)
    setStaged(edits)
  }

  function changeAutoApply(enabled: boolean) {
    saveAutoApplyLocalEdits(enabled)
    setAutoApply(enabled)
  }

  const isCustom = staged.length > 0

  return (
    <section className="release-form-section imports-track-section">
      <div className="release-form-section-header">
        <div>
          <h3>Files and tags</h3>
          <p>
            {isCustom
              ? customSummary(staged.length)
              : defaultSummary(autoApply, preview)}
          </p>
        </div>
        <div className="release-section-actions">
          {isCustom ? (
            <button
              className="button button-secondary"
              type="button"
              onClick={() => stage([])}
            >
              <RotateCcw size={16} /> Use defaults
            </button>
          ) : (
            <label className="compact-checkbox">
              <input
                checked={autoApply}
                type="checkbox"
                onChange={(event) => changeAutoApply(event.target.checked)}
              />
              <span>Apply on confirm</span>
            </label>
          )}
          <button
            className="button button-secondary"
            type="button"
            onClick={() => setFiles(importEditableFiles(draft, staged))}
          >
            <FileAudio size={16} />{' '}
            {isCustom ? 'Edit files and tags' : 'Review files and tags'}
          </button>
        </div>
      </div>
      {files ? (
        <LocalFileEditPanel
          files={files}
          onClose={() => setFiles(null)}
          onStage={stage}
        />
      ) : null}
    </section>
  )
}

type DefaultPlanPreview =
  | { status: 'loading' }
  | { status: 'ready'; renames: number; tagUpdates: number }
  | { status: 'failed' }

// Rebuilds the default plan shortly after edits so the summary stays current.
function useDefaultPlanPreview(
  draft: ReleaseImportDraft,
  isEnabled: boolean,
): DefaultPlanPreview {
  const [preview, setPreview] = useState<DefaultPlanPreview>({
    status: 'loading',
  })

  useEffect(() => {
    if (!isEnabled || !isLocalEditsAvailable()) {
      return
    }

    let isCancelled = false
    const timer = window.setTimeout(() => {
      buildDefaultLocalEdits(draft)
        .then((edits) => {
          if (!isCancelled) {
            setPreview({
              status: 'ready',
              renames: edits.filter(
                (edit) =>
                  normalizePath(edit.currentPath) !==
                  normalizePath(edit.targetPath),
              ).length,
              tagUpdates: edits.filter((edit) => hasTagValues(edit.tagChanges))
                .length,
            })
          }
        })
        .catch(() => {
          if (!isCancelled) {
            setPreview({ status: 'failed' })
          }
        })
    }, previewDelayMs)

    return () => {
      isCancelled = true
      window.clearTimeout(timer)
    }
  }, [draft, isEnabled])

  return preview
}

const previewDelayMs = 400

export function LocalEditFailureNotice({
  failure,
  onDismiss,
}: Readonly<{
  failure: StagedLocalEditOutcome | null
  onDismiss: () => void
}>) {
  if (failure?.kind !== 'failed') {
    return null
  }

  return (
    <section className="panel" aria-label="Local file changes">
      <p className="imports-status">Release added to the catalog.</p>
      <p className="imports-error" role="alert">
        {failure.message}
      </p>
      <div className="imports-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={onDismiss}
        >
          Stay here
        </button>
        <button
          className="button button-primary"
          type="button"
          onClick={() => {
            onDismiss()
            openReleaseInCatalog(failure.releaseId)
          }}
        >
          Open release
        </button>
      </div>
    </section>
  )
}

function customSummary(count: number) {
  return count === 1
    ? 'Custom plan: 1 file changes after confirm.'
    : `Custom plan: ${count} files change after confirm.`
}

function defaultSummary(autoApply: boolean, preview: DefaultPlanPreview) {
  if (!autoApply) {
    return 'Files are left unchanged when this release is confirmed.'
  }

  if (preview.status === 'loading') {
    return 'Default names and tags are applied on confirm.'
  }

  if (preview.status === 'failed') {
    return 'The default plan could not be prepared, so confirm will report it. Review files and tags to see why.'
  }

  if (preview.renames === 0 && preview.tagUpdates === 0) {
    return 'Files already match the default names and tags.'
  }

  return `Applied on confirm: ${plural(preview.renames, 'rename')}, ${plural(preview.tagUpdates, 'tag update')}.`
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}
