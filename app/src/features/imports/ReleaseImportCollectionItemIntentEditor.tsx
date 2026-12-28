import type {
  ReleaseImportCollectionItemIntentDto,
  ReleaseImportMediumIntentDto,
} from '../catalog/catalogApi'
import './import-track-target.css'

type Props = Readonly<{
  /** A Discogs release is always a new copy: wanted, or already owned. */
  newCopyOnly?: boolean
  linkedTrackCount?: number
  trackCount?: number
  intent: ReleaseImportCollectionItemIntentDto | null | undefined
  onChange: (intent: ReleaseImportCollectionItemIntentDto) => void
}>

const mediumKinds = [
  ['digital', 'Digital'],
  ['vinyl', 'Vinyl'],
  ['cd', 'CD'],
  ['cassette', 'Cassette'],
  ['other', 'Other'],
] as const

export function ReleaseImportCollectionItemIntentEditor({
  intent,
  onChange,
  newCopyOnly = false,
  linkedTrackCount = 0,
  trackCount = 0,
}: Props) {
  const current = intent ?? { kind: 'newWanted' as const, medium: null }
  const medium =
    current.kind === 'reuseExisting' ? current.expectedMedium : current.medium
  const collectionHint = `You already have it. ${linkedTrackCount} of ${trackCount} tracks are linked to your collection; a digital copy uses their files.`

  return (
    <section className="release-form-section imports-release-section">
      <div className="release-form-section-header">
        <div>
          <h3>{newCopyOnly ? 'Add to' : 'Collection item'}</h3>
          <p>
            {newCopyOnly
              ? 'Choose where the release goes and on which medium.'
              : 'Choose whether the release is wanted or reuses an owned copy.'}
          </p>
        </div>
      </div>
      {newCopyOnly && current.kind !== 'reuseExisting' ? (
        <fieldset className="import-track-target">
          <legend className="visually-hidden">Add release to</legend>
          <div className="import-track-target-options">
            <label className="import-track-target-option">
              <input
                aria-label="Wanted, You do not have this release yet"
                checked={current.kind === 'newWanted'}
                name="import-collection-status"
                type="radio"
                onChange={() => onChange({ ...current, kind: 'newWanted' })}
              />
              <span className="import-track-target-copy">
                <strong>Wanted</strong>
                <small>You do not have this release yet</small>
              </span>
            </label>
            <label className="import-track-target-option">
              <input
                aria-label={`Collection, ${collectionHint}`}
                checked={current.kind === 'newOwned'}
                name="import-collection-status"
                type="radio"
                onChange={() => onChange({ ...current, kind: 'newOwned' })}
              />
              <span className="import-track-target-copy">
                <strong>Collection</strong>
                <small>{collectionHint}</small>
              </span>
            </label>
          </div>
        </fieldset>
      ) : null}
      <div className="imports-release-grid">
        {newCopyOnly ? null : (
          <label className="settings-control">
            <span>Collection action</span>
            <select
              value={current.kind}
              onChange={(event) => {
                if (event.currentTarget.value === 'reuseExisting') {
                  onChange({
                    kind: 'reuseExisting',
                    ownedItemId: '',
                    expectedMedium: { kind: 'digital' },
                  })
                } else {
                  onChange({ kind: 'newWanted', medium: null })
                }
              }}
            >
              <option value="newWanted">Add release to Wanted</option>
              <option value="reuseExisting">Reuse an owned item</option>
            </select>
          </label>
        )}
        {!newCopyOnly && current.kind === 'reuseExisting' ? (
          <label className="settings-control">
            <span>Owned item ID</span>
            <input
              value={current.ownedItemId}
              placeholder="UUID"
              onChange={(event) =>
                onChange({ ...current, ownedItemId: event.currentTarget.value })
              }
            />
          </label>
        ) : null}
        <label className="settings-control">
          <span>Medium</span>
          <select
            value={medium?.kind ?? ''}
            onChange={(event) => {
              const nextMedium = createMedium(event.currentTarget.value)
              if (current.kind !== 'reuseExisting') {
                onChange({ ...current, medium: nextMedium })
              } else if (nextMedium) {
                onChange({ ...current, expectedMedium: nextMedium })
              }
            }}
          >
            <option value="">Select medium</option>
            {mediumKinds.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {medium?.kind === 'vinyl' ? (
          <label className="settings-control">
            <span>Format description</span>
            <input
              value={medium.formatDescription}
              onChange={(event) =>
                updateMedium(current, onChange, {
                  ...medium,
                  formatDescription: event.currentTarget.value,
                })
              }
            />
          </label>
        ) : null}
        {medium?.kind === 'cd' ? (
          <label className="settings-control">
            <span>Disc count</span>
            <input
              min={1}
              type="number"
              value={medium.discCount}
              onChange={(event) =>
                updateMedium(current, onChange, {
                  ...medium,
                  discCount:
                    Number.parseInt(event.currentTarget.value, 10) || 0,
                })
              }
            />
          </label>
        ) : null}
        {medium?.kind === 'cassette' ? (
          <label className="settings-control">
            <span>Tape type</span>
            <input
              value={medium.tapeType}
              onChange={(event) =>
                updateMedium(current, onChange, {
                  ...medium,
                  tapeType: event.currentTarget.value,
                })
              }
            />
          </label>
        ) : null}
        {medium?.kind === 'other' ? (
          <label className="settings-control">
            <span>Medium name</span>
            <input
              value={medium.name}
              onChange={(event) =>
                updateMedium(current, onChange, {
                  ...medium,
                  name: event.currentTarget.value,
                })
              }
            />
          </label>
        ) : null}
      </div>
    </section>
  )
}

function createMedium(kind: string): ReleaseImportMediumIntentDto | null {
  switch (kind) {
    case 'digital':
      return { kind }
    case 'vinyl':
      return { kind, formatDescription: '' }
    case 'cd':
      return { kind, discCount: 1 }
    case 'cassette':
      return { kind, tapeType: '' }
    case 'other':
      return { kind, name: '' }
    default:
      return null
  }
}

function updateMedium(
  intent: ReleaseImportCollectionItemIntentDto,
  onChange: Props['onChange'],
  medium: ReleaseImportMediumIntentDto,
) {
  if (intent.kind !== 'reuseExisting') {
    onChange({ ...intent, medium })
  } else {
    onChange({ ...intent, expectedMedium: medium })
  }
}
