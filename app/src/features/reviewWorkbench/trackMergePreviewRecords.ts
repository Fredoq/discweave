import type { TrackDto } from '../catalog/api/catalogTypes'
import type { TrackMergePreview, TrackMergeSelection } from './trackMergeApi'
import { validRatingChoices } from './trackMergeRatingChoices'

export function validMergePreview(
  result: TrackMergePreview,
  selection: TrackMergeSelection,
) {
  return (
    validPreviewRecords(result.records, selection) &&
    validRatingChoices(result.ratingChoices, selection) &&
    typeof result.previewToken === 'string' &&
    result.previewToken !== '' &&
    typeof result.canMerge === 'boolean' &&
    Array.isArray(result.conflicts) &&
    result.conflicts.every(
      (conflict) =>
        typeof conflict?.code === 'string' &&
        typeof conflict.message === 'string',
    ) &&
    Boolean(result.counts) &&
    Object.values(result.counts).every(
      (count) => Number.isInteger(count) && count >= 0,
    ) &&
    result.metadataPolicy === 'keepKeeper' &&
    result.keeperTrackId === selection.keeperTrackId &&
    sortedIds(result.duplicateTrackIds) ===
      sortedIds(selection.duplicateTrackIds)
  )
}

function sortedIds(ids: string[]) {
  return [...ids].sort((left, right) => left.localeCompare(right)).join(',')
}

// The confirmation must display the exact records signed into the preview,
// never fall back to older comparison cards for an incomplete response.
function validPreviewRecords(
  value: unknown,
  selection: TrackMergeSelection,
): value is TrackDto[] {
  if (!Array.isArray(value)) return false
  const expected = [
    selection.keeperTrackId,
    ...selection.duplicateTrackIds,
  ].sort((left, right) => left.localeCompare(right))
  if (value.length !== expected.length || !value.every(validRecord))
    return false
  return value
    .map((record) => record.id)
    .sort((left, right) => left.localeCompare(right))
    .every((id, index) => id === expected[index])
}

function validRecord(value: unknown): value is TrackDto {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    typeof record.title === 'string' &&
    strings(record.genres) &&
    strings(record.tags) &&
    optionalNumber(record.durationSeconds) &&
    optionalNumber(record.versionYear) &&
    (record.isOriginal == null || typeof record.isOriginal === 'boolean') &&
    optionalRows(
      record.credits,
      (row) =>
        texts(row, ['artistId', 'artistName', 'role']) &&
        (row.roles == null || strings(row.roles)),
    ) &&
    optionalRows(
      record.releaseAppearances,
      (row) =>
        texts(row, ['releaseId', 'releaseTitle', 'releaseArtist']) &&
        typeof row.position === 'number' &&
        optionalNumber(row.year) &&
        ['disc', 'side', 'label'].every(
          (key) => row[key] == null || typeof row[key] === 'string',
        ),
    ) &&
    optionalRows(
      record.digitalFiles,
      (row) =>
        texts(row, ['digitalTrackFileLinkId', 'path']) &&
        optionalNumber(row.durationSeconds) &&
        ['format', 'codec', 'quality'].every(
          (key) => row[key] == null || typeof row[key] === 'string',
        ),
    ) &&
    optionalRows(record.externalSources, () => true)
  )
}
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}
function optionalNumber(value: unknown) {
  return value == null || (typeof value === 'number' && Number.isFinite(value))
}

function texts(row: Record<string, unknown>, keys: string[]) {
  return keys.every((key) => typeof row[key] === 'string')
}
function optionalRows(
  value: unknown,
  valid: (row: Record<string, unknown>) => boolean,
) {
  return (
    value == null ||
    (Array.isArray(value) &&
      value.every(
        (row: unknown) =>
          row !== null &&
          typeof row === 'object' &&
          !Array.isArray(row) &&
          valid(row as Record<string, unknown>),
      ))
  )
}
