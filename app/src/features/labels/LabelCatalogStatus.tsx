import type { LabelDiscogsPage } from './labelDiscogsApi'
import type { useLabelDiscogs } from './useLabelDiscogs'

export function LabelCatalogFeedback({
  catalog,
  hidden,
  searching,
}: Readonly<{
  catalog: ReturnType<typeof useLabelDiscogs>
  hidden: boolean
  searching: boolean
}>) {
  if (hidden) return null
  const { addedNumber } = catalog
  return (
    <>
      {catalog.error ? (
        <div role="alert" className="label-discogs-error">
          <p>{catalog.error}</p>
          <div className="label-discogs-actions">
            <button
              type="button"
              className="button button-secondary"
              disabled={catalog.pending}
              onClick={() =>
                void (catalog.failedReleaseId
                  ? catalog.wanted(catalog.failedReleaseId)
                  : catalog.retry())
              }
            >
              {catalog.failedReleaseId ? 'Try again' : 'Retry catalog'}
            </button>
            <a href="/settings">Discogs settings</a>
          </div>
        </div>
      ) : null}
      {catalog.notice ? (
        <output className="label-discogs-feedback label-collection-note">
          {catalog.notice}
        </output>
      ) : null}
      {addedNumber ? (
        <div className="label-discogs-feedback label-discogs-actions">
          <output>
            <strong>{addedNumber.catalogNumber}</strong>{' '}
            {addedNumber.confirms ? 'matched to' : 'added to'}{' '}
            <strong>{addedNumber.title}</strong>.
          </output>
          <button
            type="button"
            className="label-text-button"
            disabled={catalog.pending}
            onClick={() => void catalog.undoNumber(addedNumber)}
          >
            Undo
          </button>
        </div>
      ) : null}
      {catalog.pending ? (
        <div className="label-discogs-feedback label-discogs-actions">
          <output>
            {searching && catalog.page
              ? `Looking for matching releases… ${catalog.loadedCount} of ${catalog.page.total} Discogs entries checked.`
              : 'Loading Discogs…'}
          </output>
          <button
            type="button"
            className="label-text-button"
            onClick={catalog.cancel}
          >
            Cancel request
          </button>
        </div>
      ) : null}
      {!catalog.preferences && !catalog.pending && !catalog.error ? (
        <div className="label-discogs-empty">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void catalog.retry()}
          >
            Load catalog preferences
          </button>
        </div>
      ) : null}
    </>
  )
}

export function LabelCatalogEmpty({
  page,
  visibleCount,
}: Readonly<{ page: LabelDiscogsPage | null; visibleCount: number }>) {
  if (!page || visibleCount > 0) return null
  return (
    <p className="label-discogs-empty">
      {page.page < page.pages
        ? 'No loaded releases match these filters.'
        : 'No releases in this catalog match these filters.'}
    </p>
  )
}

export function LabelCatalogFooter({
  page,
  loadedCount,
  visibleCount,
  pending,
  onLoadMore,
}: Readonly<{
  page: LabelDiscogsPage | null
  loadedCount: number
  visibleCount: number
  pending: boolean
  onLoadMore: () => void
}>) {
  const hasMore = Boolean(page && page.page < page.pages)
  let coverage = ''
  if (page)
    coverage = hasMore
      ? 'Filters apply only to loaded entries.'
      : 'All catalog pages loaded.'
  return (
    <footer className="label-discogs-footer">
      <output>
        {visibleCount} catalog rows shown · {loadedCount} loaded
        {page ? ` of ${page.total} Discogs entries` : ''}.<br />
        {coverage}
      </output>
      {hasMore ? (
        <button
          type="button"
          className="button button-secondary"
          disabled={pending}
          onClick={onLoadMore}
        >
          Load more releases
        </button>
      ) : null}
      <details className="label-discogs-help">
        <summary>Understanding unmatched entries</summary>
        <p>
          An unmatched edition is not necessarily missing from your collection.
          The same release under another number matches by artist and title on
          this label, so check it before adding the number: a single and an
          album can share a title. A possible match has the same number, or a
          similar one such as 008 and 008DGTL with a similar title or artist.
          Nothing is added or merged automatically. Prefixes are inferred from
          loaded numbers, not official series. Entries without a number remain
          available when all prefixes are shown.
        </p>
      </details>
      <span className="label-discogs-attribution">
        Data provided by Discogs.
      </span>
    </footer>
  )
}
