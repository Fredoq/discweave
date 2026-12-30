import { ChevronDown, ExternalLink, RefreshCw, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useLabelDiscogs } from './useLabelDiscogs'
import {
  catalogPrefixOptions,
  filterByMatchStatus,
  filterDiscogsCatalog,
  readMatchStatusFilter,
  writeMatchStatusFilter,
  type MatchStatusFilter,
} from './labelDiscogsModel'
import { LabelAppliedPrefixes } from './LabelAppliedPrefixes'
import { LabelMatchStatusFilter } from './LabelMatchStatusFilter'
import { LabelDiscogsReleaseList } from './LabelDiscogsReleaseList'
import { LabelDiscogsChooser } from './LabelDiscogsChooser'
import { LabelCatalogPrefixPopover } from './LabelCatalogPrefixPopover'
import {
  LabelCatalogEmpty,
  LabelCatalogFeedback,
  LabelCatalogFooter,
} from './LabelCatalogStatus'
import { useCatalogAutoLoad } from './useCatalogAutoLoad'
import './label-discogs.css'

const emptyPrefixes: string[] = []

export function LabelDiscogsCatalog({
  labelId,
  labelName,
  onNavigate,
  onCatalogChanged = () => {},
}: Readonly<{
  labelId: string
  labelName: string
  onNavigate: (url: string) => boolean
  onCatalogChanged?: () => void
}>) {
  const catalog = useLabelDiscogs(labelId, onNavigate, onCatalogChanged)
  const [query, setQuery] = useState('')
  const [chooserOpen, setChooserOpen] = useState(false)
  const [prefixOpen, setPrefixOpen] = useState(false)
  const [showOther, setShowOther] = useState(false)
  const [matchStatus, setMatchStatus] = useState(() =>
    readMatchStatusFilter(labelId),
  )
  const preferences = catalog.preferences
  const prefixes = preferences?.prefixes ?? emptyPrefixes
  const options = useMemo(
    () => catalogPrefixOptions(catalog.items, prefixes),
    [catalog.items, prefixes],
  )
  const matching = useMemo(
    () => filterDiscogsCatalog(catalog.items, showOther ? [] : prefixes, query),
    [catalog.items, prefixes, query, showOther],
  )
  const visible = filterByMatchStatus(matching, matchStatus)
  const narrowed = matchStatus !== 'all' || (prefixes.length > 0 && !showOther)
  const autoLoad = useCatalogAutoLoad(
    catalog,
    visible.length,
    narrowed && !query.trim(),
  )
  const selectedId = preferences?.discogsLabelId

  function changeMatchStatus(next: MatchStatusFilter) {
    autoLoad.reset()
    setMatchStatus(next)
    writeMatchStatusFilter(labelId, next)
  }

  function openChooser() {
    catalog.resetSearch()
    setChooserOpen(true)
    void catalog.search(labelName)
  }
  function closeChooser() {
    if (catalog.pending) catalog.cancel()
    catalog.resetSearch()
    setChooserOpen(false)
  }
  function closePrefixes() {
    if (catalog.pending) catalog.cancel()
    setPrefixOpen(false)
  }
  async function applyLabel(id: string) {
    autoLoad.reset()
    const saved = await catalog.save(id, id === selectedId ? prefixes : [])
    if (saved) {
      setChooserOpen(false)
      setQuery('')
      setShowOther(false)
    }
    return saved
  }
  async function applyPrefixes(next: string[]) {
    if (!selectedId) return false
    autoLoad.reset()
    const saved = await catalog.save(selectedId, next)
    if (saved) {
      setPrefixOpen(false)
      setShowOther(false)
    }
    return saved
  }

  return (
    <section className="label-discogs" aria-label="Discogs label catalog">
      <LabelCatalogFeedback
        catalog={catalog}
        hidden={chooserOpen || prefixOpen}
        searching={autoLoad.searching}
      />
      {preferences && !selectedId ? (
        <div className="label-discogs-empty">
          <h3>Explore this label on Discogs</h3>
          <p>
            Choose its Discogs page to compare releases with your collection.
            Your existing records stay unchanged.
          </p>
          <button
            type="button"
            className="button button-primary"
            disabled={catalog.pending}
            onClick={openChooser}
          >
            Choose Discogs label
          </button>
        </div>
      ) : null}
      {selectedId ? (
        <>
          <div className="label-discogs-identity">
            <a
              href={`https://www.discogs.com/label/${encodeURIComponent(selectedId)}`}
              target="_blank"
              rel="noreferrer"
            >
              {preferences.discogsLabelName} · Discogs #{selectedId}{' '}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
            <span className="label-discogs-identity-actions">
              <button
                type="button"
                className="label-text-button"
                disabled={catalog.pending}
                onClick={openChooser}
              >
                Change label
              </button>
              <button
                type="button"
                className="label-text-button"
                aria-label="Disconnect catalog"
                disabled={catalog.pending}
                onClick={() => {
                  void catalog.save(null, [])
                  setQuery('')
                  setShowOther(false)
                }}
              >
                Disconnect<span className="visually-hidden"> catalog</span>
              </button>
            </span>
          </div>
          <div className="label-discogs-toolbar">
            <label className="search-field label-discogs-search">
              <span className="search-icon" aria-hidden="true">
                <Search size={15} />
              </span>
              <span className="visually-hidden">Search loaded releases</span>
              <input
                type="search"
                value={query}
                placeholder="Search loaded releases"
                onChange={(event) => {
                  autoLoad.reset()
                  setQuery(event.target.value)
                }}
              />
            </label>
            <div className="label-prefix-anchor">
              <button
                type="button"
                className="button button-secondary"
                disabled={catalog.pending}
                aria-expanded={prefixOpen}
                aria-haspopup="dialog"
                onClick={() => setPrefixOpen(!prefixOpen)}
              >
                Catalog prefixes ({prefixes.length || 'all'}){' '}
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {prefixOpen ? (
                <LabelCatalogPrefixPopover
                  initialPrefixes={prefixes}
                  options={options}
                  pending={catalog.pending}
                  error={catalog.error}
                  onApply={applyPrefixes}
                  onCancel={closePrefixes}
                />
              ) : null}
            </div>
            <button
              type="button"
              className="button button-secondary label-discogs-refresh"
              aria-label="Reload catalog"
              title="Reload catalog"
              disabled={catalog.pending}
              onClick={() => {
                autoLoad.reset()
                void catalog.retry()
              }}
            >
              <RefreshCw size={14} />
            </button>
          </div>
          <LabelAppliedPrefixes
            prefixes={prefixes}
            pending={catalog.pending}
            showOther={showOther}
            onApply={(next) => void applyPrefixes(next)}
            onToggleOther={() => {
              autoLoad.reset()
              setShowOther(!showOther)
            }}
          />
          {catalog.page ? (
            <LabelMatchStatusFilter
              items={matching}
              value={matchStatus}
              onChange={changeMatchStatus}
            />
          ) : null}
          <LabelDiscogsReleaseList
            items={visible}
            busy={catalog.pending}
            onWanted={(id) => void catalog.wanted(id)}
            onAddNumber={(target) => void catalog.addNumber(target)}
          />
          <LabelCatalogEmpty
            page={catalog.pending ? null : catalog.page}
            visibleCount={visible.length}
          />
          <LabelCatalogFooter
            page={catalog.page}
            loadedCount={catalog.loadedCount}
            visibleCount={visible.length}
            pending={catalog.pending}
            onLoadMore={autoLoad.loadMore}
          />
        </>
      ) : null}
      {chooserOpen ? (
        <LabelDiscogsChooser
          candidates={catalog.candidates}
          searchTotal={catalog.searchTotal}
          searched={catalog.searched}
          initialQuery={labelName}
          selectedId={selectedId ?? null}
          pending={catalog.pending}
          error={catalog.error}
          onSearch={(value) => void catalog.search(value)}
          onApply={applyLabel}
          onCancel={closeChooser}
        />
      ) : null}
    </section>
  )
}
