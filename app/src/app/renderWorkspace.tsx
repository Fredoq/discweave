import { resolveRoute, type AppRoutePath } from './routes'
import { DiscoverWorkspace } from '../features/discover/DiscoverWorkspace'
import type { ReactNode } from 'react'
import type { ArtistRecord } from '../features/artists/artistsData'
import { ArtistsWorkspace } from '../features/artists/ArtistsWorkspace'
import { CatalogAddEntryFlow } from '../features/catalog/CatalogAddEntryFlow'
import { CatalogWorkspace } from '../features/catalog/CatalogWorkspace'
import type {
  CatalogState,
  DiscogsArtistApplyRequest,
  DictionaryEntry,
  DictionaryEntryRequest,
  DictionaryEntryUpdateRequest,
  RatingCriterion,
  RatingCriterionRequest,
  RatingCriterionUpdateRequest,
  RatingTargetType,
} from '../features/catalog/catalogApi'
import { ExportsWorkspace } from '../features/exports/ExportsWorkspace'
import { ImportsWorkspace } from '../features/imports/ImportsWorkspace'
import type { LabelRecord } from '../features/labels/labelsData'
import { LabelsWorkspace } from '../features/labels/LabelsWorkspace'
import type { OwnedItemRecord } from '../features/ownedItems/ownedItemsData'
import { OwnedItemsWorkspace } from '../features/ownedItems/OwnedItemsWorkspace'
import type { PlaylistRecord } from '../features/playlists/playlistsData'
import { PlaylistsWorkspace } from '../features/playlists/PlaylistsWorkspace'
import type {
  ReleaseRecord,
  ReleaseTracklistSubmissionRow,
} from '../features/releases/releasesData'
import { ReleasesWorkspace } from '../features/releases/ReleasesWorkspace'
import type { RelationRecord } from '../features/relations/relationsData'
import { RelationsWorkspace } from '../features/relations/RelationsWorkspace'
import { ReviewWorkbenchWorkspace } from '../features/reviewWorkbench/ReviewWorkbenchWorkspace'
import { SectionPlaceholder } from '../features/sections/SectionPlaceholder'
import { ServerSettingsWorkspace } from '../features/settings/ServerSettingsWorkspace'
import { SettingsWorkspace } from '../features/settings/SettingsWorkspace'
import type { TrackRecord } from '../features/tracks/tracksData'
import type { TrackRelationDto } from '../features/catalog/api/catalogTypes'
import type { StackRelationCommand } from '../features/catalog/api/ownedRelationsClient'
import { TracksWorkspace } from '../features/tracks/TracksWorkspace'

export const manualEntryRoutes = new Set<AppRoutePath>([
  '/artists',
  '/labels',
  '/releases',
  '/tracks',
  '/owned-items',
  '/relations',
  '/playlists',
])

export function renderWorkspace(
  path: AppRoutePath,
  isManualEntryOpen: boolean,
  isCatalogAddEntryOpen: boolean,
  onManualEntryClose: () => void,
  onCatalogAddEntryClose: () => void,
  catalogState: {
    artists: ArtistRecord[]
    catalogAddEntryPanel?: ReactNode
    labels: LabelRecord[]
    locationSearch: string
    releases: ReleaseRecord[]
    tracks: TrackRecord[]
    ownedItems: OwnedItemRecord[]
    relations: RelationRecord[]
    playlists: PlaylistRecord[]
    searchRefreshKey: number
    serverBackedCatalog: boolean
    hasLoadedFullCatalog: boolean
    dictionaries: NonNullable<CatalogState['dictionaries']>
    discogsIntegrationStatus: NonNullable<CatalogState['discogsIntegration']>
    ratingCriteria: NonNullable<CatalogState['ratingCriteria']>
    ratings: NonNullable<CatalogState['ratings']>
    onAddArtist: (
      artist: ArtistRecord,
      discogsArtist?: DiscogsArtistApplyRequest | null,
    ) => void
    onAddLabel: (label: LabelRecord) => void
    onAddRelease: (
      release: ReleaseRecord,
      tracks: TrackRecord[],
      tracklist: ReleaseTracklistSubmissionRow[],
    ) => void
    onAddTrack: (track: TrackRecord) => void
    onAddOwnedItem: (item: OwnedItemRecord) => Promise<boolean | string>
    onAddRelation: (relation: RelationRecord) => Promise<boolean>
    onAddPlaylist: (playlist: PlaylistRecord) => Promise<PlaylistRecord>
    onUpdateArtist: (
      artist: ArtistRecord,
      discogsArtist?: DiscogsArtistApplyRequest | null,
    ) => void
    onUpdateLabel: (label: LabelRecord) => void
    onUpdateRelease: (
      release: ReleaseRecord,
      tracks?: TrackRecord[],
      tracklist?: ReleaseTracklistSubmissionRow[],
    ) => void
    onUpdateTrack: (track: TrackRecord) => void
    onUpdateOwnedItem: (item: OwnedItemRecord) => Promise<boolean>
    onUpdateRelation: (relation: RelationRecord) => Promise<boolean>
    onUpdatePlaylist: (playlist: PlaylistRecord) => Promise<PlaylistRecord>
    onDeleteArtist: (artistId: string) => void
    onDeleteLabel: (labelId: string) => void
    onDeleteRelease: (releaseId: string) => void
    onRemoveReleaseCover: (releaseId: string) => Promise<void> | void
    onUploadReleaseCover: (
      releaseId: string,
      file: File,
    ) => Promise<void> | void
    onDeleteTrack: (trackId: string) => void
    onDeleteOwnedItem: (itemId: string) => Promise<boolean>
    onDeleteRelation: (relationId: string) => Promise<boolean>
    onDeletePlaylist: (playlistId: string) => void
    onCreateDictionaryEntry: (entry: DictionaryEntryRequest) => void
    onUpdateDictionaryEntry: (
      entryId: string,
      entry: DictionaryEntryUpdateRequest,
    ) => void
    onDeleteDictionaryEntry: (entry: DictionaryEntry) => void
    onReplaceDictionaryEntry: (
      entry: DictionaryEntry,
      replacementCode: string,
    ) => void
    onCreateRatingCriterion: (criterion: RatingCriterionRequest) => void
    onUpdateRatingCriterion: (
      criterionId: string,
      criterion: RatingCriterionUpdateRequest,
    ) => void
    onDeleteRatingCriterion: (criterion: RatingCriterion) => void
    onRateTarget: (
      targetType: RatingTargetType,
      targetId: string,
      criterionId: string,
      value: number,
      standout?: boolean,
    ) => void
    onDeleteRating: (
      targetType: RatingTargetType,
      targetId: string,
      criterionId: string,
    ) => void
    onDiscogsIntegrationStatusChange: (
      status: NonNullable<CatalogState['discogsIntegration']>,
    ) => void
    onCatalogChanged: () => void
    onStackRelationSaved: (
      relation: TrackRelationDto,
      command: StackRelationCommand,
    ) => void
    onNavigateToUrl: (href: string, options?: { replace?: boolean }) => boolean
    onSessionExpired: () => void
  },
) {
  const shouldUseServerWorkspace =
    catalogState.serverBackedCatalog && !catalogState.hasLoadedFullCatalog

  switch (path) {
    case '/discover':
      return (
        <DiscoverWorkspace
          key={catalogState.locationSearch}
          locationSearch={catalogState.locationSearch}
          onNavigateToUrl={catalogState.onNavigateToUrl}
        />
      )
    case '/catalog':
      return (
        <CatalogWorkspace
          onCatalogChanged={catalogState.onCatalogChanged}
          addEntryPanel={
            catalogState.catalogAddEntryPanel ??
            (isCatalogAddEntryOpen ? (
              <CatalogAddEntryFlow
                artists={catalogState.artists}
                dictionaries={catalogState.dictionaries}
                labels={catalogState.labels}
                ownedItems={catalogState.ownedItems}
                playlists={catalogState.playlists}
                relations={catalogState.relations}
                releases={catalogState.releases}
                tracks={catalogState.tracks}
                onAddArtist={catalogState.onAddArtist}
                onAddLabel={catalogState.onAddLabel}
                onAddOwnedItem={catalogState.onAddOwnedItem}
                onAddRelation={catalogState.onAddRelation}
                onAddRelease={catalogState.onAddRelease}
                onAddTrack={catalogState.onAddTrack}
                onCancel={onCatalogAddEntryClose}
              />
            ) : null)
          }
          artists={catalogState.artists}
          dictionaries={catalogState.dictionaries}
          labels={catalogState.labels}
          locationSearch={catalogState.locationSearch}
          onRemoveReleaseCover={catalogState.onRemoveReleaseCover}
          onUploadReleaseCover={catalogState.onUploadReleaseCover}
          ownedItems={catalogState.ownedItems}
          playlists={catalogState.playlists}
          relations={catalogState.relations}
          releases={catalogState.releases}
          searchRefreshKey={catalogState.searchRefreshKey}
          serverBacked={catalogState.serverBackedCatalog}
          tracks={catalogState.tracks}
        />
      )
    case '/artists':
      return (
        <ArtistsWorkspace
          onAddRelation={catalogState.onAddRelation}
          onUpdateRelation={catalogState.onUpdateRelation}
          onDeleteRelation={catalogState.onDeleteRelation}
          dictionaries={catalogState.dictionaries}
          artists={catalogState.artists}
          isManualEntryOpen={isManualEntryOpen}
          locationSearch={catalogState.locationSearch}
          onAddArtist={catalogState.onAddArtist}
          onDeleteArtist={catalogState.onDeleteArtist}
          onManualEntryClose={onManualEntryClose}
          onUpdateArtist={catalogState.onUpdateArtist}
          ownedItems={catalogState.ownedItems}
          playlists={catalogState.playlists}
          relations={catalogState.relations}
          releases={catalogState.releases}
          ratingCriteria={catalogState.ratingCriteria}
          onDeleteRating={catalogState.onDeleteRating}
          onRateTarget={catalogState.onRateTarget}
          discogsIntegrationStatus={catalogState.discogsIntegrationStatus}
          tracks={catalogState.tracks}
        />
      )
    case '/releases':
      return (
        <ReleasesWorkspace
          onAddOwnedItem={catalogState.onAddOwnedItem}
          onUpdateOwnedItem={catalogState.onUpdateOwnedItem}
          onDeleteOwnedItem={catalogState.onDeleteOwnedItem}
          artists={catalogState.artists}
          isManualEntryOpen={isManualEntryOpen}
          locationSearch={catalogState.locationSearch}
          onAddRelease={catalogState.onAddRelease}
          onCatalogChanged={catalogState.onCatalogChanged}
          onDeleteRelease={catalogState.onDeleteRelease}
          onRemoveReleaseCover={catalogState.onRemoveReleaseCover}
          onManualEntryClose={onManualEntryClose}
          onUpdateRelease={catalogState.onUpdateRelease}
          onUploadReleaseCover={catalogState.onUploadReleaseCover}
          ownedItems={catalogState.ownedItems}
          releases={catalogState.releases}
          relations={catalogState.relations}
          playlists={catalogState.playlists}
          tracks={catalogState.tracks}
          ratingCriteria={catalogState.ratingCriteria}
          onDeleteRating={catalogState.onDeleteRating}
          onRateTarget={catalogState.onRateTarget}
          dictionaries={catalogState.dictionaries}
          discogsIntegrationStatus={catalogState.discogsIntegrationStatus}
        />
      )
    case '/tracks':
      return (
        <TracksWorkspace
          onAddRelation={catalogState.onAddRelation}
          onUpdateRelation={catalogState.onUpdateRelation}
          onDeleteRelation={catalogState.onDeleteRelation}
          artists={catalogState.artists}
          isManualEntryOpen={isManualEntryOpen}
          locationSearch={catalogState.locationSearch}
          onAddTrack={catalogState.onAddTrack}
          onCatalogChanged={catalogState.onCatalogChanged}
          onStackRelationSaved={catalogState.onStackRelationSaved}
          onNavigateToUrl={catalogState.onNavigateToUrl}
          onDeleteTrack={catalogState.onDeleteTrack}
          onManualEntryClose={onManualEntryClose}
          onUpdateTrack={catalogState.onUpdateTrack}
          playlists={catalogState.playlists}
          releases={catalogState.releases}
          relations={catalogState.relations}
          serverBackedCatalog={catalogState.serverBackedCatalog}
          tracks={catalogState.tracks}
          ratingCriteria={catalogState.ratingCriteria}
          onDeleteRating={catalogState.onDeleteRating}
          onRateTarget={catalogState.onRateTarget}
          dictionaries={catalogState.dictionaries}
          discogsIntegrationStatus={catalogState.discogsIntegrationStatus}
        />
      )
    case '/playlists':
      return (
        <PlaylistsWorkspace
          isManualEntryOpen={isManualEntryOpen}
          locationSearch={catalogState.locationSearch}
          onManualEntryClose={onManualEntryClose}
          onAddPlaylist={catalogState.onAddPlaylist}
          onDeletePlaylist={catalogState.onDeletePlaylist}
          onUpdatePlaylist={catalogState.onUpdatePlaylist}
          playlists={catalogState.playlists}
          ratings={catalogState.ratings}
          releases={catalogState.releases}
          tracks={catalogState.tracks}
          ownedItems={catalogState.ownedItems}
          artists={catalogState.artists}
          ratingCriteria={catalogState.ratingCriteria}
        />
      )
    case '/labels':
      return (
        <LabelsWorkspace
          isManualEntryOpen={isManualEntryOpen}
          labels={catalogState.labels}
          onNavigateToUrl={catalogState.onNavigateToUrl}
          locationSearch={catalogState.locationSearch}
          onAddLabel={catalogState.onAddLabel}
          onCatalogChanged={catalogState.onCatalogChanged}
          onDeleteLabel={catalogState.onDeleteLabel}
          onManualEntryClose={onManualEntryClose}
          onUpdateLabel={catalogState.onUpdateLabel}
          ownedItems={catalogState.ownedItems}
          releases={catalogState.releases}
        />
      )
    case '/owned-items':
      return (
        <OwnedItemsWorkspace
          isManualEntryOpen={isManualEntryOpen}
          items={catalogState.ownedItems}
          locationSearch={catalogState.locationSearch}
          onAddItem={catalogState.onAddOwnedItem}
          onDeleteItem={catalogState.onDeleteOwnedItem}
          onManualEntryClose={onManualEntryClose}
          onUpdateItem={catalogState.onUpdateOwnedItem}
          playlists={catalogState.playlists}
          releases={catalogState.releases}
          relations={catalogState.relations}
          tracks={catalogState.tracks}
          dictionaries={catalogState.dictionaries}
        />
      )
    case '/review-workbench':
      return (
        <ReviewWorkbenchWorkspace
          onCatalogChanged={catalogState.onCatalogChanged}
          locationSearch={catalogState.locationSearch}
          onNavigateToUrl={catalogState.onNavigateToUrl}
        />
      )
    case '/relations':
      return (
        <RelationsWorkspace
          artists={catalogState.artists}
          isManualEntryOpen={isManualEntryOpen}
          locationSearch={catalogState.locationSearch}
          onAddRelation={catalogState.onAddRelation}
          onDeleteRelation={catalogState.onDeleteRelation}
          onManualEntryClose={onManualEntryClose}
          onUpdateRelation={catalogState.onUpdateRelation}
          ownedItems={catalogState.ownedItems}
          playlists={catalogState.playlists}
          relations={catalogState.relations}
          releases={catalogState.releases}
          tracks={catalogState.tracks}
          dictionaries={catalogState.dictionaries}
        />
      )
    case '/settings':
      return shouldUseServerWorkspace ? (
        <ServerSettingsWorkspace
          onCreateEntry={catalogState.onCreateDictionaryEntry}
          onDeleteEntry={catalogState.onDeleteDictionaryEntry}
          onReplaceEntry={catalogState.onReplaceDictionaryEntry}
          onUpdateEntry={catalogState.onUpdateDictionaryEntry}
          onCreateRatingCriterion={catalogState.onCreateRatingCriterion}
          onDeleteRatingCriterion={catalogState.onDeleteRatingCriterion}
          onUpdateRatingCriterion={catalogState.onUpdateRatingCriterion}
          onSessionExpired={catalogState.onSessionExpired}
          searchRefreshKey={catalogState.searchRefreshKey}
          discogsIntegrationStatus={catalogState.discogsIntegrationStatus}
          onDiscogsIntegrationStatusChange={
            catalogState.onDiscogsIntegrationStatusChange
          }
        />
      ) : (
        <SettingsWorkspace
          dictionaries={catalogState.dictionaries}
          discogsIntegrationStatus={catalogState.discogsIntegrationStatus}
          onCreateEntry={catalogState.onCreateDictionaryEntry}
          onDeleteEntry={catalogState.onDeleteDictionaryEntry}
          onReplaceEntry={catalogState.onReplaceDictionaryEntry}
          onUpdateEntry={catalogState.onUpdateDictionaryEntry}
          ratingCriteria={catalogState.ratingCriteria}
          onCreateRatingCriterion={catalogState.onCreateRatingCriterion}
          onDeleteRatingCriterion={catalogState.onDeleteRatingCriterion}
          onDiscogsIntegrationStatusChange={
            catalogState.onDiscogsIntegrationStatusChange
          }
          onUpdateRatingCriterion={catalogState.onUpdateRatingCriterion}
        />
      )
    case '/imports':
      return (
        <ImportsWorkspace
          artists={catalogState.artists}
          dictionaries={catalogState.dictionaries}
          locationSearch={catalogState.locationSearch}
          ownedItems={catalogState.ownedItems}
          ratingCriteria={catalogState.ratingCriteria}
          onCatalogChanged={catalogState.onCatalogChanged}
          onSessionExpired={catalogState.onSessionExpired}
        />
      )
    case '/exports':
      return (
        <ExportsWorkspace
          artists={catalogState.artists}
          countsAreLoaded={
            !catalogState.serverBackedCatalog ||
            catalogState.hasLoadedFullCatalog
          }
          dictionaries={catalogState.dictionaries}
          ownedItems={catalogState.ownedItems}
          onSessionExpired={catalogState.onSessionExpired}
          playlists={catalogState.playlists}
          ratingCriteria={catalogState.ratingCriteria}
          relations={catalogState.relations}
          releases={catalogState.releases}
          tracks={catalogState.tracks}
        />
      )
    default:
      return <SectionPlaceholder route={resolveRoute(path)} />
  }
}
