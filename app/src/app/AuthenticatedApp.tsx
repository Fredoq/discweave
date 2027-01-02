import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AppShell } from './AppShell'
import {
  CatalogErrorPanel,
  CatalogStatusPanel,
  CatalogSyncErrorNotice,
} from './AuthenticatedAppPanels'
import { catalogErrorMessage } from './catalogErrorMessage'
import type { AppRoutePath } from './routes'
import {
  CatalogApiError,
  createArtist,
  createDictionaryEntry,
  createLabel,
  createOwnedItem,
  createPlaylist,
  createRatingCriterion,
  createRelation,
  createRelease,
  createTrack,
  defaultCatalogDictionaries,
  deleteArtist,
  deleteDictionaryEntry,
  deleteLabel,
  deleteOwnedItem,
  deletePlaylist,
  deleteRatingCriterion,
  deleteRelation,
  deleteRelease,
  deleteTrack,
  emptyCatalogState,
  getInitialCatalogStateForTests,
  loadCatalog,
  replaceDictionaryEntry,
  removeReleaseCover,
  updateArtist,
  updateDictionaryEntry,
  updateLabel,
  updateOwnedItem,
  updatePlaylist,
  updateRatingCriterion,
  updateRelation,
  updateRelease,
  updateTrack,
  uploadReleaseCover,
  type CatalogState,
} from '../features/catalog/catalogApi'
import { usePlaylistSave } from './usePlaylistSave'
import { useRatingSave } from './useRatingSave'
import { applyTrackStackRelation } from './catalogTrackStackState'
import type { StackRelationCommand } from '../features/catalog/api/ownedRelationsClient'
import type { TrackRelationDto } from '../features/catalog/api/catalogTypes'
import { RatingAveragesContext } from '../features/ratings/ratingAverages'
import { manualEntryRoutes, renderWorkspace } from './renderWorkspace'
import { routeRequiresFullCatalog } from './routeRequirements'
import { useAppNavigation } from './useAppNavigation'
import { useDiscogsIntegrationStatus } from './useDiscogsIntegrationStatus'

export function AuthenticatedApp({
  sessionEmail,
  sessionRole,
  sessionError,
  onLogout,
  logoutPending,
}: Readonly<{
  sessionEmail: string
  sessionRole: string
  sessionError: string | null
  onLogout: () => void
  logoutPending: boolean
}>) {
  const [actionStatus, setActionStatus] = useState<string | null>(null)
  const [isCatalogAddEntryOpen, setCatalogAddEntryOpen] = useState(false)
  const { activeRoute, locationSearch, navigate, navigateToUrl } =
    useAppNavigation({
      onLocationChange: () => setCatalogAddEntryOpen(false),
      onNavigate: () => {
        setActionStatus(null)
        setCatalogAddEntryOpen(false)
      },
    })
  const [catalogSearchRefreshKey, setCatalogSearchRefreshKey] = useState(0)
  const [manualEntryOpen, setManualEntryOpen] = useState<
    Partial<Record<AppRoutePath, boolean>>
  >({})
  const [initialCatalogState] = useState(getInitialCatalogStateForTests)
  const [hasLoadedFullCatalog, setHasLoadedFullCatalog] = useState(
    Boolean(initialCatalogState),
  )
  const [catalog, setCatalog] = useState<CatalogState>(
    initialCatalogState ?? emptyCatalogState,
  )
  const { discogsIntegrationStatus, handleDiscogsIntegrationStatusChange } =
    useDiscogsIntegrationStatus({
      activePath: activeRoute.path,
      hasLoadedFullCatalog,
      initialCatalogState,
      onLogout,
    })
  const [catalogStatus, setCatalogStatus] = useState<
    'loading' | 'ready' | 'error'
  >(
    initialCatalogState || !routeRequiresFullCatalog(activeRoute.path)
      ? 'ready'
      : 'loading',
  )
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const onLogoutRef = useRef(onLogout)
  const saveState = {
    onLogout,
    setCatalog,
    setCatalogSearchRefreshKey,
    setActionStatus,
    setCatalogError,
  }
  const savePlaylist = usePlaylistSave({ sessionEmail, ...saveState })
  const { saveRating, loadWithRatings } = useRatingSave({
    catalog,
    ...saveState,
  })
  useEffect(() => {
    onLogoutRef.current = onLogout
  }, [onLogout])
  async function refreshCatalog({
    preserveCurrentCatalog = false,
  }: { preserveCurrentCatalog?: boolean } = {}) {
    if (!initialCatalogState && !preserveCurrentCatalog) {
      setCatalogStatus('loading')
    }
    setCatalogError(null)

    try {
      setCatalog(await loadWithRatings(loadCatalog))
      setHasLoadedFullCatalog(true)
      setCatalogStatus('ready')
      return true
    } catch (error) {
      if (error instanceof CatalogApiError && error.status === 401) {
        onLogout()
        return false
      }

      setCatalogStatus(preserveCurrentCatalog ? 'ready' : 'error')
      setCatalogError(catalogErrorMessage(error))
      return false
    }
  }

  useEffect(() => {
    if (
      initialCatalogState ||
      hasLoadedFullCatalog ||
      !routeRequiresFullCatalog(activeRoute.path)
    ) {
      return
    }

    let isCurrent = true
    queueMicrotask(() => {
      if (!isCurrent) {
        return
      }

      setCatalogStatus('loading')
      setCatalogError(null)
    })

    void loadCatalog()
      .then((loadedCatalog) => {
        if (!isCurrent) {
          return
        }

        setCatalog(loadedCatalog)
        setHasLoadedFullCatalog(true)
        setCatalogStatus('ready')
      })
      .catch((error) => {
        if (!isCurrent) {
          return
        }

        if (error instanceof CatalogApiError && error.status === 401) {
          onLogoutRef.current()
          return
        }

        setCatalogStatus('error')
        setCatalogError(catalogErrorMessage(error))
      })

    return () => {
      isCurrent = false
    }
  }, [activeRoute.path, hasLoadedFullCatalog, initialCatalogState])

  async function runCatalogMutation(
    mutation: () => Promise<void>,
    successMessage: string,
    preserveEditorOnError = false,
  ): Promise<boolean> {
    setActionStatus(null)
    setCatalogError(null)

    try {
      await mutation()
      if (initialCatalogState) {
        setCatalog(getInitialCatalogStateForTests() ?? emptyCatalogState)
        setCatalogSearchRefreshKey((key) => key + 1)
        setCatalogStatus('ready')
        setActionStatus(successMessage)
        return true
      }
      if (hasLoadedFullCatalog || routeRequiresFullCatalog(activeRoute.path)) {
        const refreshed = await refreshCatalog({ preserveCurrentCatalog: true })
        if (refreshed) {
          setCatalogSearchRefreshKey((key) => key + 1)
          setActionStatus(successMessage)
        }
      } else {
        setCatalogSearchRefreshKey((key) => key + 1)
        setCatalogStatus('ready')
        setActionStatus(successMessage)
      }
      return true
    } catch (error) {
      if (error instanceof CatalogApiError && error.status === 401) {
        onLogout()
        return false
      }

      setCatalogStatus(
        initialCatalogState && !preserveEditorOnError ? 'error' : 'ready',
      )
      setCatalogError(catalogErrorMessage(error))
      return false
    }
  }

  const handleRouteAction = () => {
    if (!activeRoute.actionLabel) {
      return
    }

    if (activeRoute.path === '/catalog') {
      setActionStatus(null)
      setCatalogAddEntryOpen(true)
      if (!initialCatalogState && !hasLoadedFullCatalog) {
        setCatalogStatus('loading')
        void refreshCatalog({ preserveCurrentCatalog: true })
      }
      return
    }

    if (manualEntryRoutes.has(activeRoute.path)) {
      setActionStatus(null)
      if (
        activeRoute.path !== '/artists' &&
        !initialCatalogState &&
        !hasLoadedFullCatalog
      ) {
        setActionStatus('Loading entry data…')
        void refreshCatalog({ preserveCurrentCatalog: true }).then((loaded) => {
          if (!loaded) {
            setActionStatus('Entry data could not be loaded.')
            return
          }

          setActionStatus(null)
          setManualEntryOpen((openForms) => ({
            ...openForms,
            [activeRoute.path]: true,
          }))
        })
        return
      }

      setManualEntryOpen((openForms) => ({
        ...openForms,
        [activeRoute.path]: true,
      }))
      return
    }

    setActionStatus(`${activeRoute.actionLabel} is not available yet.`)
  }

  const fullCatalogRequired = routeRequiresFullCatalog(activeRoute.path)
  const fullCatalogPending =
    fullCatalogRequired && !initialCatalogState && !hasLoadedFullCatalog
  let catalogAddEntryPanel: ReactNode
  if (isCatalogAddEntryOpen && !hasLoadedFullCatalog && !initialCatalogState) {
    if (catalogStatus === 'loading') {
      catalogAddEntryPanel = (
        <CatalogStatusPanel message="Loading entry data…" />
      )
    } else if (catalogError) {
      catalogAddEntryPanel = (
        <CatalogErrorPanel
          message={catalogError}
          onRetry={() => {
            setCatalogStatus('loading')
            void refreshCatalog({ preserveCurrentCatalog: true })
          }}
        />
      )
    }
  }

  let workspace: ReactNode
  if (fullCatalogRequired && catalogStatus === 'error') {
    workspace = (
      <CatalogErrorPanel
        message={catalogError ?? 'Catalog data could not be loaded.'}
        onRetry={() => {
          void refreshCatalog()
        }}
      />
    )
  } else if (
    fullCatalogPending ||
    (fullCatalogRequired && catalogStatus === 'loading')
  ) {
    workspace = <CatalogStatusPanel message="Loading catalog…" />
  } else {
    workspace = (
      <RatingAveragesContext.Provider value={catalog}>
        {catalogError ? (
          <CatalogSyncErrorNotice
            message={catalogError}
            onRetry={() => {
              void refreshCatalog()
            }}
          />
        ) : null}
        {renderWorkspace(
          activeRoute.path,
          Boolean(manualEntryOpen[activeRoute.path]),
          isCatalogAddEntryOpen,
          () =>
            setManualEntryOpen((openForms) => ({
              ...openForms,
              [activeRoute.path]: false,
            })),
          () => setCatalogAddEntryOpen(false),
          {
            locationSearch,
            artists: catalog.artists,
            catalogAddEntryPanel,
            labels: catalog.labels ?? [],
            searchRefreshKey: catalogSearchRefreshKey,
            releases: catalog.releases,
            tracks: catalog.tracks,
            ownedItems: catalog.ownedItems,
            relations: catalog.relations,
            playlists: catalog.playlists,
            serverBackedCatalog: !initialCatalogState,
            hasLoadedFullCatalog,
            dictionaries: catalog.dictionaries ?? defaultCatalogDictionaries,
            discogsIntegrationStatus,
            ratingCriteria: catalog.ratingCriteria ?? [],
            ratings: catalog.ratings ?? [],
            onAddArtist: (artist, discogsArtist) => {
              void runCatalogMutation(
                () => createArtist(artist, discogsArtist),
                'Artist saved.',
              )
            },
            onAddLabel: (label) => {
              void runCatalogMutation(() => createLabel(label), 'Label saved.')
            },
            onAddRelease: (release, tracks, tracklist) => {
              void runCatalogMutation(
                () => createRelease(release, tracks, tracklist),
                'Release saved.',
              )
            },
            onAddTrack: (track) => {
              void runCatalogMutation(() => createTrack(track), 'Track saved.')
            },
            onAddOwnedItem: async (item) => {
              let persistedId = item.id
              const saved = await runCatalogMutation(
                async () => {
                  persistedId = await createOwnedItem(item)
                },
                'Owned item saved.',
                true,
              )
              return saved ? persistedId : false
            },
            onAddRelation: (relation) =>
              runCatalogMutation(
                () => createRelation(relation),
                'Relation saved.',
                true,
              ),
            onAddPlaylist: (playlist) => savePlaylist(playlist, createPlaylist),
            onUpdateArtist: (artist, discogsArtist) => {
              void runCatalogMutation(
                () => updateArtist(artist, discogsArtist),
                'Artist saved.',
              )
            },
            onUpdateLabel: (label) => {
              void runCatalogMutation(() => updateLabel(label), 'Label saved.')
            },
            onUpdateRelease: (release, tracks, tracklist) => {
              void runCatalogMutation(
                () => updateRelease(release, tracks, tracklist),
                'Release saved.',
              )
            },
            onUpdateTrack: (track) => {
              void runCatalogMutation(() => updateTrack(track), 'Track saved.')
            },
            onUpdateOwnedItem: (item) =>
              runCatalogMutation(
                () => updateOwnedItem(item),
                'Owned item saved.',
                true,
              ),
            onUpdateRelation: (relation) =>
              runCatalogMutation(
                () => updateRelation(relation),
                'Relation saved.',
                true,
              ),
            onUpdatePlaylist: (playlist) =>
              savePlaylist(playlist, updatePlaylist),
            onDeleteArtist: (artistId) => {
              void runCatalogMutation(
                () => deleteArtist(artistId),
                'Artist deleted.',
              )
            },
            onDeleteLabel: (labelId) => {
              void runCatalogMutation(
                () => deleteLabel(labelId),
                'Label deleted.',
              )
            },
            onDeleteRelease: (releaseId) => {
              void runCatalogMutation(
                () => deleteRelease(releaseId),
                'Release deleted.',
              )
            },
            onRemoveReleaseCover: async (releaseId) => {
              await runCatalogMutation(
                () => removeReleaseCover(releaseId),
                'Release cover removed.',
              )
            },
            onUploadReleaseCover: async (releaseId, file) => {
              await runCatalogMutation(
                () => uploadReleaseCover(releaseId, file),
                'Release cover saved.',
              )
            },
            onDeleteTrack: (trackId) => {
              void runCatalogMutation(
                () => deleteTrack(trackId),
                'Track deleted.',
              )
            },
            onDeleteOwnedItem: (itemId) => {
              return runCatalogMutation(
                () => deleteOwnedItem(itemId),
                'Owned item deleted.',
                true,
              )
            },
            onDeleteRelation: (relationId) => {
              const relation = catalog.relations.find(
                (item) => item.id === relationId,
              )
              if (!relation) {
                setActionStatus('Relation could not be found for deletion.')
                return Promise.resolve(false)
              }

              return runCatalogMutation(
                () => deleteRelation(relation),
                'Relation deleted.',
                true,
              )
            },
            onDeletePlaylist: (playlistId) => {
              void runCatalogMutation(
                () => deletePlaylist(playlistId),
                'Playlist deleted.',
              )
            },
            onCreateDictionaryEntry: (entry) => {
              void runCatalogMutation(
                () => createDictionaryEntry(entry),
                'Dictionary entry saved.',
              )
            },
            onUpdateDictionaryEntry: (entryId, entry) => {
              void runCatalogMutation(
                () => updateDictionaryEntry(entryId, entry),
                'Dictionary entry saved.',
              )
            },
            onDeleteDictionaryEntry: (entry) => {
              void runCatalogMutation(
                () => deleteDictionaryEntry(entry),
                'Dictionary entry deleted.',
              )
            },
            onReplaceDictionaryEntry: (entry, replacementCode) => {
              void runCatalogMutation(
                () => replaceDictionaryEntry(entry, replacementCode),
                'Dictionary entry replaced.',
              )
            },
            onCreateRatingCriterion: (criterion) => {
              void runCatalogMutation(
                () => createRatingCriterion(criterion),
                'Rating criterion saved.',
              )
            },
            onUpdateRatingCriterion: (criterionId, criterion) => {
              void runCatalogMutation(
                () => updateRatingCriterion(criterionId, criterion),
                'Rating criterion saved.',
              )
            },
            onDeleteRatingCriterion: (criterion) => {
              void runCatalogMutation(
                () => deleteRatingCriterion(criterion),
                'Rating criterion deleted.',
              )
            },
            onRateTarget: (...[targetType, targetId, criterionId, ...rest]) => {
              const rating = { value: rest[0], standout: rest[1] === true }
              void saveRating({ targetType, targetId, criterionId, rating })
            },
            onDeleteRating: (targetType, targetId, criterionId) => {
              void saveRating({ targetType, targetId, criterionId })
            },
            onDiscogsIntegrationStatusChange:
              handleDiscogsIntegrationStatusChange,
            onCatalogChanged: () => {
              if (hasLoadedFullCatalog) {
                void refreshCatalog({ preserveCurrentCatalog: true })
              } else {
                setCatalogSearchRefreshKey((key) => key + 1)
              }
            },
            onStackRelationSaved: (
              relation: TrackRelationDto,
              command: StackRelationCommand,
            ) => {
              if (
                ![relation.sourceTrackId, relation.targetTrackId].every(
                  (trackId) =>
                    catalog.tracks.some((track) => track.id === trackId),
                )
              ) {
                void refreshCatalog({ preserveCurrentCatalog: true })
                return
              }

              setCatalog(
                (current) =>
                  applyTrackStackRelation(current, relation, command) ??
                  current,
              )
              setCatalogSearchRefreshKey((key) => key + 1)
            },
            onNavigateToUrl: navigateToUrl,
            onSessionExpired: onLogout,
          },
        )}
      </RatingAveragesContext.Provider>
    )
  }

  return (
    <AppShell
      actionStatus={actionStatus}
      activeRoute={activeRoute}
      logoutPending={logoutPending}
      onLogout={onLogout}
      sessionError={sessionError}
      session={{ email: sessionEmail, role: sessionRole }}
      onNavigate={navigate}
      onNavigateToUrl={navigateToUrl}
      onRouteAction={handleRouteAction}
    >
      {workspace}
    </AppShell>
  )
}
