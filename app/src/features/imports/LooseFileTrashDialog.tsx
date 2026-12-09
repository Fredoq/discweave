import { Folder, FolderX, LoaderCircle, Trash2 } from 'lucide-react'
import type { LooseFileTrashGroup } from './looseFileTrash'
import type { LooseFileTrash } from './useLooseFileTrash'
import './imports-trash.css'

export function LooseFileTrashDialog({
  trash,
}: Readonly<{ trash: LooseFileTrash }>) {
  const { state } = trash
  if (state.status === 'closed') {
    return null
  }

  const headingId = 'loose-file-trash-dialog-title'
  const groups =
    state.status === 'planning' ? [] : (state.selection?.groups ?? [])
  const fileCount = groups.reduce(
    (count, group) => count + group.candidates.length,
    0,
  )
  const isTrashing =
    state.status === 'trashing' ||
    (state.status === 'failed' && state.isSaving === true)

  return (
    <div className="imports-confirmation-backdrop">
      <dialog
        open
        aria-labelledby={headingId}
        aria-modal="true"
        className="imports-confirmation-dialog imports-trash-dialog"
      >
        <div className="imports-confirmation-header">
          <div>
            <p className="section-label">Delete from disk</p>
            <h2 id={headingId}>
              {fileCount > 0
                ? `Move ${formatCount(fileCount, 'loose file')} to Trash?`
                : 'Move loose files to Trash?'}
            </h2>
            {groups.length > 0 ? (
              <p>{formatCount(groups.length, 'folder')}</p>
            ) : null}
          </div>
        </div>

        {state.status === 'planning' ? (
          <p className="imports-status">
            <LoaderCircle
              aria-hidden="true"
              className="imports-track-play-spinner"
              size={14}
            />{' '}
            Checking loose files...
          </p>
        ) : null}
        {groups.map((group) => (
          <LooseTrashGroupSummary
            group={group}
            isInteractive={state.status === 'ready'}
            key={group.folderPath}
            onSelectFolder={() => {
              void trash.selectFolder(group)
            }}
          />
        ))}
        {groups.length > 0 ? (
          <p className="imports-trash-note">
            Files go to the macOS Trash and can be restored from there. The
            loose files will be marked Moved to Trash.
          </p>
        ) : null}
        {state.status === 'failed' ? (
          <p className="imports-error" role="alert">
            {state.message}
          </p>
        ) : null}

        <div className="imports-confirmation-footer">
          <button
            className="button button-secondary"
            disabled={isTrashing}
            type="button"
            onClick={trash.cancel}
          >
            {state.status === 'failed' ? 'Close' : 'Cancel'}
          </button>
          {state.status === 'failed' && state.unrecorded ? (
            <button
              className="button button-primary"
              disabled={state.isSaving}
              type="button"
              onClick={() => {
                void trash.retryRecord()
              }}
            >
              {state.isSaving ? 'Saving...' : 'Retry saving'}
            </button>
          ) : null}
          <button
            className="button button-danger"
            disabled={state.status !== 'ready'}
            type="button"
            onClick={() => {
              void trash.confirm()
            }}
          >
            <Trash2 aria-hidden="true" size={16} />
            {isTrashing ? 'Moving to Trash...' : 'Move to Trash'}
          </button>
        </div>
      </dialog>
    </div>
  )
}

function LooseTrashGroupSummary({
  group,
  isInteractive,
  onSelectFolder,
}: Readonly<{
  group: LooseFileTrashGroup
  isInteractive: boolean
  onSelectFolder: () => void
}>) {
  const { plan } = group
  const isFolder = plan.mode === 'folder'
  const audioCount = plan.audioFiles.length
  const siblingCount = group.unselectedSiblingIds.length

  return (
    <section
      aria-label={`Files to move from ${folderName(group.folderPath)}`}
      className="imports-confirmation-section imports-trash-plan"
    >
      <div
        className={
          isFolder
            ? 'imports-trash-target'
            : 'imports-trash-target imports-trash-target-keep'
        }
      >
        {isFolder ? (
          <FolderX aria-hidden="true" size={18} />
        ) : (
          <Folder aria-hidden="true" size={18} />
        )}
        <div>
          <strong>{targetLabel(isFolder, audioCount)}</strong>
          <TrashFolderPath path={plan.folderPath ?? group.folderPath} />
          <ul className="imports-trash-counts">
            <li>{formatCount(audioCount, 'audio file')}</li>
            {isFolder && plan.otherFileCount > 0 ? (
              <li>
                {formatCount(plan.otherFileCount, 'other file')} (
                {otherFileSummary(plan.otherFileCount, plan.otherFileSamples)})
              </li>
            ) : null}
            {plan.missingFiles.length > 0 ? (
              <li>
                {formatCount(plan.missingFiles.length, 'file')} already missing
              </li>
            ) : null}
          </ul>
          {!isFolder && siblingCount > 0 ? (
            <p className="imports-trash-note">
              {formatCount(siblingCount, 'other loose file')} from this folder{' '}
              {siblingCount === 1 ? 'is' : 'are'} not selected.{' '}
              <button
                className="imports-trash-link"
                disabled={!isInteractive}
                type="button"
                onClick={onSelectFolder}
              >
                Select all {audioCount + siblingCount} loose files in this
                folder
              </button>
            </p>
          ) : null}
          {!isFolder && siblingCount === 0 && plan.foreignAudioFileCount > 0 ? (
            <p className="imports-trash-note">
              The folder also holds{' '}
              {formatCount(plan.foreignAudioFileCount, 'audio file')} from other
              releases.
            </p>
          ) : null}
        </div>
      </div>
    </section>
  )
}

function TrashFolderPath({ path }: Readonly<{ path: string }>) {
  const separatorIndex = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  const parent = path.slice(0, separatorIndex)

  return (
    <div className="imports-trash-path" title={path}>
      <span className="imports-trash-folder-name">{folderName(path)}</span>
      {parent ? (
        <span className="imports-trash-folder-parent">{parent}</span>
      ) : null}
    </div>
  )
}

function folderName(path: string) {
  const separatorIndex = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return path.slice(separatorIndex + 1)
}

function otherFileSummary(count: number, samples: string[]) {
  return count > samples.length
    ? `${samples.join(', ')}, …`
    : samples.join(', ')
}

function targetLabel(isFolder: boolean, audioCount: number) {
  if (isFolder) {
    return 'The whole folder goes to Trash'
  }

  const verb = audioCount === 1 ? 'goes' : 'go'
  return `Only ${formatCount(audioCount, 'file')} ${verb} to Trash, the folder stays`
}

function formatCount(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}
