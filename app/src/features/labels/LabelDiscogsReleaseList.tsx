import { catalogEntityHref } from '../catalog/catalogLinks'
import type { LabelDiscogsRelease } from './labelDiscogsApi'
import { hasCatalogNumber } from './labelDiscogsModel'

const matchLabels = {
  exact: 'Exact edition match',
  catalogNumber: 'Catalog number match',
  otherNumber: 'Same release, other number',
  unmatched: 'Unmatched',
}

type Match = LabelDiscogsRelease['matches'][number]
type AddNumber = (target: {
  releaseId: string
  title: string
  catalogNumber: string
}) => void

export function LabelDiscogsReleaseList({
  items,
  busy,
  onWanted,
  onAddNumber,
}: Readonly<{
  items: LabelDiscogsRelease[]
  busy: boolean
  onWanted: (id: string) => void
  onAddNumber: AddNumber
}>) {
  return (
    <div className="label-discogs-table-wrap">
      <table className="label-discogs-table" aria-label="Discogs releases">
        <thead>
          <tr>
            <th scope="col">Catalog no.</th>
            <th scope="col">Artist / release</th>
            <th scope="col">Year / format</th>
            <th scope="col">Match status</th>
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={`${item.externalId}:${item.catalogNumber}`}>
              <td className="label-discogs-number">
                {hasCatalogNumber(item.catalogNumber)
                  ? item.catalogNumber
                  : 'No catalog number'}
              </td>
              <td>
                <strong>{item.artist || 'Unknown artist'}</strong>
                <a
                  className="detail-link"
                  href={`https://www.discogs.com/release/${encodeURIComponent(item.externalId)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.title}
                </a>
              </td>
              <td className="label-discogs-format">
                <span>{item.year || 'Unknown year'}</span>
                <span>{item.format || 'Unknown format'}</span>
              </td>
              <td>
                <span
                  className={`label-match-badge label-match-${item.matchKind}`}
                >
                  {matchLabels[item.matchKind]}
                </span>
                {item.matches.length ? (
                  <ul className="label-discogs-matches">
                    {item.matches.map((match) => (
                      <li key={match.releaseId}>
                        <MatchedRelease match={match} />
                        {item.matchKind === 'otherNumber' &&
                        item.matches.length > 1 ? (
                          <AddNumberButton
                            item={item}
                            match={match}
                            busy={busy}
                            onAddNumber={onAddNumber}
                          />
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </td>
              <td className="label-discogs-row-action">
                <RowActions
                  item={item}
                  busy={busy}
                  onWanted={onWanted}
                  onAddNumber={onAddNumber}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function MatchedRelease({ match }: Readonly<{ match: Match }>) {
  const status = [
    match.inCollection ? 'In collection' : '',
    match.wanted ? 'Wanted' : '',
  ].filter(Boolean)
  const details = [
    ...(status.length ? status : ['Catalog record']),
    match.catalogNumbers.join(', '),
  ]
  return (
    <>
      <a
        href={catalogEntityHref({ kind: 'release', id: match.releaseId })}
        title={match.title}
      >
        {match.title}
      </a>
      <span>{details.filter(Boolean).join(' · ')}</span>
    </>
  )
}

function AddNumberButton({
  item,
  match,
  busy,
  onAddNumber,
}: Readonly<{
  item: LabelDiscogsRelease
  match: Match
  busy: boolean
  onAddNumber: AddNumber
}>) {
  const numbers = match.catalogNumbers.join(', ') || 'no recorded number'
  return (
    <button
      type="button"
      className="button button-secondary"
      disabled={busy}
      onClick={() =>
        onAddNumber({
          releaseId: match.releaseId,
          title: match.title,
          catalogNumber: item.catalogNumber,
        })
      }
      aria-label={`Add number to release ${match.title} (${numbers}): ${item.catalogNumber}`}
    >
      Add number to release
    </button>
  )
}

function RowActions({
  item,
  busy,
  onWanted,
  onAddNumber,
}: Readonly<{
  item: LabelDiscogsRelease
  busy: boolean
  onWanted: (id: string) => void
  onAddNumber: AddNumber
}>) {
  if (item.matchKind === 'exact') return null
  if (item.matchKind === 'unmatched')
    return (
      <button
        type="button"
        className="button button-secondary"
        disabled={busy}
        onClick={() => onWanted(item.externalId)}
        aria-label={`Add release ${item.title}`}
      >
        Add release
      </button>
    )
  return (
    <>
      {item.matchKind === 'otherNumber' && item.matches.length === 1 ? (
        <AddNumberButton
          item={item}
          match={item.matches[0]}
          busy={busy}
          onAddNumber={onAddNumber}
        />
      ) : null}
      <button
        type="button"
        className="label-text-button label-discogs-separate"
        disabled={busy}
        onClick={() => onWanted(item.externalId)}
        aria-label={`Add as separate release ${item.title}`}
      >
        Add as separate release
      </button>
    </>
  )
}
