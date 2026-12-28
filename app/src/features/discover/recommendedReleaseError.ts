import { CatalogApiError } from '../catalog/api/httpClient'

const reasons: Readonly<Record<string, string>> = {
  'external_metadata.not_configured':
    'Discogs is not connected. Add an access token in Settings.',
  'external_metadata.unauthorized':
    'Discogs rejected the access token. Check it in Settings.',
  'external_metadata.not_found': 'Discogs no longer has this release.',
  'external_metadata.timeout': 'Discogs did not answer in time.',
  'external_metadata.unavailable': 'Discogs is not available right now.',
  'external_metadata.invalid_response':
    'Discogs returned data that DiscWeave could not read.',
  'import.recommended_release_invalid':
    'Discogs has no usable title, artist, or tracklist for this release.',
}

/** Says why a Discogs release did not open in the import editor. */
export function recommendedReleaseError(error: unknown) {
  return `The release could not be opened. ${reason(error)} Nothing has been added to your collection.`
}

function reason(error: unknown) {
  if (!(error instanceof CatalogApiError))
    return 'The connection failed; check Imports for a draft that was already created.'
  if (error.code === 'external_metadata.rate_limited') {
    return 'Discogs is receiving too many requests. Wait a minute, then try again.'
  }
  return (
    reasons[error.code ?? ''] ??
    `DiscWeave reported an error (${error.code ?? `HTTP ${error.status}`}).`
  )
}
