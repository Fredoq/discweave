import { labelDiscogsCatalogHref } from '../catalog/catalogLinks'
import type { ReleaseImportDraft } from '../catalog/catalogApi'
import { safeDiscogsUrl } from '../discover/discoverApi'
import './import-draft-header.css'

export function ImportDraftHeader({
  draft,
}: Readonly<{ draft: ReleaseImportDraft }>) {
  return (
    <div className="detail-header">
      <h2>{draft.title}</h2>
      {draft.isRecommendedRelease ? (
        <DiscogsDraftSummary draft={draft} />
      ) : (
        <p>
          {draft.sourceKind === 'externalMetadata'
            ? 'Metadata-only release draft'
            : draft.relativePath}
        </p>
      )}
    </div>
  )
}

function DiscogsDraftSummary({
  draft,
}: Readonly<{ draft: ReleaseImportDraft }>) {
  const source = draft.externalSources?.find(
    (item) =>
      item.providerCode === 'discogs' && item.resourceType === 'release',
  )
  const discogsUrl = source
    ? safeDiscogsUrl(source.sourceUrl, source.externalId)
    : null
  const labelId = openedFromLabel(draft.id)
  const addedTo =
    draft.collectionItemIntent?.kind === 'newOwned' ? 'collection' : 'Wanted'

  return (
    <>
      <p>
        {draft.status === 'confirmed'
          ? `Added to ${addedTo}.`
          : 'Prefilled from Discogs. Your edits are kept.'}
      </p>
      {discogsUrl || labelId ? (
        <p className="imports-wanted-links">
          {discogsUrl ? (
            <a
              className="detail-link"
              href={discogsUrl}
              target="_blank"
              rel="noreferrer"
            >
              View on Discogs
            </a>
          ) : null}
          {labelId ? (
            <a className="detail-link" href={labelDiscogsCatalogHref(labelId)}>
              Back to label catalog
            </a>
          ) : null}
        </p>
      ) : null}
    </>
  )
}

/** The label whose Discogs catalog opened this draft, taken from the page URL. */
function openedFromLabel(draftId: string) {
  const params = new URLSearchParams(window.location.search)
  return params.get('draft') === draftId ? params.get('fromLabel') : null
}
