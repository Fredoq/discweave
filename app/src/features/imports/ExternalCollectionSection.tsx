import type { ReleaseImportDraft } from '../catalog/catalogApi'
import { ExternalProvenanceSelectionPanel } from './ExternalProvenanceSelectionPanel'
import { ReleaseImportCollectionItemIntentEditor } from './ReleaseImportCollectionItemIntentEditor'

/** Collection choices of a metadata-only draft that has no original binding. */
export function ExternalCollectionSection({
  draft,
  pendingAction,
  onChange,
  onSelectRelease,
  onSelectTrack,
}: Readonly<{
  draft: ReleaseImportDraft
  pendingAction: string | null
  onChange: (draft: ReleaseImportDraft) => void
  onSelectRelease: (releaseId: string) => void
  onSelectTrack: (trackId: string) => void
}>) {
  if (draft.sourceKind !== 'externalMetadata' || draft.selectedOriginalBinding)
    return null

  return (
    <>
      {draft.isRecommendedRelease ? null : (
        <ExternalProvenanceSelectionPanel
          key={`provenance-${draft.externalReviewRevision ?? 0}`}
          draft={draft}
          isPending={
            pendingAction === 'external-provenance-release' ||
            pendingAction === 'external-provenance-track'
          }
          onSelectRelease={onSelectRelease}
          onSelectTrack={onSelectTrack}
        />
      )}
      <ReleaseImportCollectionItemIntentEditor
        intent={draft.collectionItemIntent}
        wantedOnly={draft.isRecommendedRelease}
        onChange={(collectionItemIntent) =>
          onChange({ ...draft, collectionItemIntent })
        }
      />
    </>
  )
}
