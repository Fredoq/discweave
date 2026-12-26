import { useEffect, useRef, useState } from 'react'
import type { TrackDto } from '../catalog/api/catalogTypes'
import { TrackMergeMetadata } from './TrackMergeMetadata'
import { validPreviewRecords } from './trackMergePreviewRecords'
import { CatalogApiError } from '../catalog/api/httpClient'
import {
  confirmTrackMerge,
  previewTrackMerge,
  type TrackMergePreview,
  type TrackMergeSelection,
} from './trackMergeApi'
import './track-merge.css'

type Props = {
  selection: TrackMergeSelection
  /** Names a record as the comparison does, such as "Record 1". */
  recordLabel: (id: string) => string
  onPreviewRecords: (records: TrackDto[]) => void
  onBusy: (busy: boolean) => void
  onMerged: () => void
  onUncertain: () => void
}

export function DuplicateTrackMerge({
  selection,
  recordLabel,
  onBusy,
  onPreviewRecords,
  onMerged,
  onUncertain,
}: Readonly<Props>) {
  const [preview, setPreview] = useState<TrackMergePreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const alive = useRef(true)
  const pending = useRef(false)
  const uncertainResult = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  async function loadPreview() {
    if (pending.current || uncertain) return
    pending.current = true
    setBusy(true)
    setPreview(null)
    setConfirmed(false)
    setError(null)
    try {
      const result = await previewTrackMerge(selection)
      if (!alive.current) return
      if (
        !validPreviewRecords(result.records, selection) ||
        typeof result.previewToken !== 'string' ||
        !result.previewToken ||
        typeof result.canMerge !== 'boolean' ||
        !Array.isArray(result.conflicts) ||
        !result.conflicts.every(
          (conflict) =>
            conflict &&
            typeof conflict.code === 'string' &&
            typeof conflict.message === 'string',
        ) ||
        !result.counts ||
        !Object.values(result.counts).every(
          (count) => Number.isInteger(count) && count >= 0,
        ) ||
        result.metadataPolicy !== 'keepKeeper' ||
        result.keeperTrackId !== selection.keeperTrackId ||
        [...result.duplicateTrackIds]
          .sort((left, right) => left.localeCompare(right))
          .join(',') !==
          [...selection.duplicateTrackIds]
            .sort((left, right) => left.localeCompare(right))
            .join(',')
      ) {
        throw new Error('Unexpected preview')
      }
      onPreviewRecords(result.records)
      setPreview(result)
    } catch (reason) {
      if (alive.current) setError(previewErrorMessage(reason))
    } finally {
      pending.current = false
      if (alive.current) setBusy(false)
    }
  }

  async function merge() {
    if (
      pending.current ||
      !confirmed ||
      !preview?.canMerge ||
      preview.conflicts.length ||
      uncertain
    )
      return
    pending.current = true
    setBusy(true)
    onBusy(true)
    setError(null)
    try {
      const result = await confirmTrackMerge(preview)
      if (
        result.keeperTrackId !== preview.keeperTrackId ||
        !Array.isArray(result.mergedTrackIds) ||
        [...result.mergedTrackIds]
          .sort((left, right) => left.localeCompare(right))
          .join(',') !==
          [...preview.duplicateTrackIds]
            .sort((left, right) => left.localeCompare(right))
            .join(',')
      )
        throw new Error('Unverified merge result')
      // Refresh even if navigation unmounted the comparison during the request.
      onMerged()
    } catch (reason) {
      if (!alive.current) {
        onUncertain()
        return
      }
      setPreview(null)
      setConfirmed(false)
      if (
        reason instanceof CatalogApiError &&
        reason.status >= 400 &&
        reason.status < 500
      ) {
        setError(
          reason.code === 'track_merge.preview_stale'
            ? 'The collection changed since this preview. Review a new preview before merging.'
            : `${reason.message} Review a new preview or change your selection.`,
        )
      } else {
        uncertainResult.current = true
        setUncertain(true)
        setError(
          'The merge result could not be verified. It may have completed. Do not retry: close and refresh the collection to check the records first.',
        )
      }
    } finally {
      pending.current = false
      if (alive.current) {
        setBusy(false)
        onBusy(uncertainResult.current)
      }
    }
  }

  const duplicateCount = selection.duplicateTrackIds.length

  return (
    <section
      className="track-merge-panel"
      aria-label="Merge preview"
      aria-live="polite"
    >
      <header className="track-merge-heading">
        <div>
          <h3>Merge preview</h3>
          <p>
            The kept record retains its title, duration, year and Original
            recording marker. Genres, tags, external sources and credits are
            combined. Release rows, positions and file links are preserved; the
            selected duplicate Track records are deleted.
          </p>
        </div>
        {uncertain ? (
          <button
            className="button button-secondary"
            type="button"
            onClick={onUncertain}
          >
            Close and refresh collection
          </button>
        ) : (
          <button
            className="button button-secondary"
            type="button"
            disabled={busy}
            onClick={() => void loadPreview()}
          >
            {previewButtonLabel(busy, preview !== null)}
          </button>
        )}
      </header>
      {error ? (
        <p className="track-merge-error" role="alert">
          {error}
        </p>
      ) : null}
      {preview ? (
        <>
          <TrackMergeMetadata
            records={preview.records}
            keeperId={preview.keeperTrackId}
            recordLabel={recordLabel}
          />
          <section
            className="track-merge-group"
            aria-label="Attached to the duplicates"
          >
            <h4>
              Attached to the{' '}
              {duplicateCount === 1 ? 'duplicate' : 'duplicates'}
            </h4>
            <dl className="track-merge-counts">
              {Object.entries(preview.counts).map(([name, count]) => (
                <div
                  key={name}
                  className={count ? undefined : 'track-merge-count-empty'}
                >
                  <dt>{countLabel(name)}</dt>
                  <dd>{count}</dd>
                </div>
              ))}
            </dl>
            <p className="track-merge-note">
              These move to the kept record. Matching credits, ratings and
              relations are combined.
            </p>
          </section>
          {preview.conflicts.length ? (
            <div className="track-merge-conflicts" role="alert">
              <p>
                Merge blocked. Resolve these conflicts or select different
                records:
              </p>
              <ul>
                {preview.conflicts.map((conflict, index) => (
                  <li key={`${conflict.code}-${index}`}>{conflict.message}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {preview.canMerge && !preview.conflicts.length ? (
            <footer className="track-merge-footer">
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={(event) =>
                    setConfirmed(event.currentTarget.checked)
                  }
                />
                <span>
                  I confirm these are the same recording and want to delete the{' '}
                  {duplicateCount} selected duplicate Track{' '}
                  {duplicateCount === 1 ? 'record' : 'records'}.
                </span>
              </label>
              <button
                className="button button-primary"
                type="button"
                disabled={busy || !confirmed}
                onClick={() => void merge()}
              >
                {busy ? 'Merging…' : 'Merge selected duplicates'}
              </button>
            </footer>
          ) : (
            <p>
              No changes were made. Merge is unavailable for this selection.
            </p>
          )}
        </>
      ) : null}
    </section>
  )
}

function countLabel(name: string) {
  const words = name.replace(/([A-Z])/g, ' $1').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function previewErrorMessage(reason: unknown) {
  const detail =
    reason instanceof CatalogApiError
      ? `${reason.message} (HTTP ${reason.status}). `
      : ''
  return `Merge preview could not be loaded. ${detail}Try a new preview.`
}

function previewButtonLabel(busy: boolean, hasPreview: boolean) {
  if (busy) return 'Checking…'
  return hasPreview ? 'Refresh merge preview' : 'Preview merge'
}
