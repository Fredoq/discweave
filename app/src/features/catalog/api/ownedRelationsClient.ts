import {
  isDigitalOwnedItem,
  type OwnedItemRecord,
} from '../../ownedItems/ownedItemsData'
import type { RelationRecord } from '../../relations/relationsData'
import { activeDictionaries } from './catalogDefaults'
import {
  toArtistRelationRecord,
  toTrackRelationRecord,
} from './catalogEntityMappers'
import { getJson, sendDelete, sendJson } from './httpClient'
import { updateTestCatalogState } from './testCatalogStore'
import { unlinkRelationRecord } from './stateMutationHelpers'
import {
  toArtistRelationTypeCode,
  toConditionCode,
  toMediumRequest,
  toOwnershipStatusCode,
  toTrackRelationTypeCode,
} from './catalogRequestMappers'
import type {
  ArtistDto,
  ArtistRelationDto,
  OwnedItemDto,
  TrackDto,
  TrackRelationDto,
} from './catalogTypes'

export type StackRelationCommand = Readonly<{
  sourceTrackId: string
  targetRootTrackId: string
  relationTypeCode: string
  markTargetAsOriginal: boolean
}>

export async function loadRelationDetail(
  relationId: string,
): Promise<RelationRecord | null> {
  const encodedId = encodeURIComponent(relationId)
  const artistRelation = await getJson<ArtistRelationDto>(
    `/api/artist-relations/${encodedId}`,
  )

  if (artistRelation) {
    return toArtistRelationRecord(
      artistRelation,
      new Map<string, ArtistDto>(),
      activeDictionaries,
    )
  }

  const trackRelation = await getJson<TrackRelationDto>(
    `/api/track-relations/${encodedId}`,
  )

  if (!trackRelation) {
    return null
  }

  return toTrackRelationRecord(
    trackRelation,
    new Map<string, TrackDto>(),
    activeDictionaries,
  )
}

export async function createStackRelation(
  command: StackRelationCommand,
): Promise<TrackRelationDto | null> {
  let savedTestRelation: TrackRelationDto | null = null
  if (
    updateTestCatalogState((state) => {
      const sourceTrack = state.tracks.find(
        (track) => track.id === command.sourceTrackId,
      )
      const targetRootTrack = state.tracks.find(
        (track) => track.id === command.targetRootTrackId,
      )

      if (!sourceTrack || !targetRootTrack) {
        return state
      }

      const relationTypeCode = toTrackRelationTypeCode(command.relationTypeCode)
      const existingRelation = state.relations.find(
        (relation) =>
          relation.sourceLink?.kind === 'track' &&
          relation.sourceLink.id === command.sourceTrackId &&
          relation.targetLink?.kind === 'track' &&
          relation.targetLink.id === command.targetRootTrackId &&
          toTrackRelationTypeCode(relation.relationType) === relationTypeCode,
      )
      const nextRelation: RelationRecord = {
        id: crypto.randomUUID(),
        source: sourceTrack.title,
        sourceLink: { kind: 'track', id: sourceTrack.id },
        sourceType: 'Track',
        target: targetRootTrack.title,
        targetLink: { kind: 'track', id: targetRootTrack.id },
        targetType: 'Track',
        relationType: relationTypeCode,
        role: '',
        context: '',
        evidence: '',
        linkedEntity: targetRootTrack.title,
        linkedEntityLink: { kind: 'track', id: targetRootTrack.id },
        linkedEntityType: 'Track',
        direction: '',
        searchHints: [
          sourceTrack.title,
          targetRootTrack.title,
          relationTypeCode,
        ],
      }
      const savedRelation = existingRelation ?? nextRelation
      savedTestRelation = {
        id: savedRelation.id,
        sourceTrackId: command.sourceTrackId,
        targetTrackId: command.targetRootTrackId,
        type: relationTypeCode,
        sourceTrackTitle: sourceTrack.title,
        targetTrackTitle: targetRootTrack.title,
      }

      return {
        ...state,
        tracks: state.tracks.map((track) =>
          track.id === command.targetRootTrackId && command.markTargetAsOriginal
            ? { ...track, isOriginal: true }
            : track,
        ),
        relations: existingRelation
          ? state.relations
          : [...state.relations, nextRelation],
      }
    })
  ) {
    return savedTestRelation
  }

  return sendJson<TrackRelationDto>('/api/track-relations/stack', 'POST', {
    sourceTrackId: command.sourceTrackId,
    targetTrackId: command.targetRootTrackId,
    type: toTrackRelationTypeCode(command.relationTypeCode),
    markTargetAsOriginal: command.markTargetAsOriginal,
  })
}

export type MoveStackCommand = StackRelationCommand &
  Readonly<{ memberTrackIds: readonly string[] }>

// Moves the root of a stack and all its members into another stack. The server
// rejects the move when the members differ from the ones the user reviewed.
export function moveStack(command: MoveStackCommand) {
  return sendJson<TrackRelationDto>('/api/track-relations/stack/move', 'POST', {
    sourceTrackId: command.sourceTrackId,
    targetTrackId: command.targetRootTrackId,
    type: toTrackRelationTypeCode(command.relationTypeCode),
    markTargetAsOriginal: command.markTargetAsOriginal,
    memberTrackIds: command.memberTrackIds,
  })
}

export type StackOriginalCommand = Readonly<{
  newOriginalTrackId: string
  currentOriginalTrackId: string
  relationTypeCode: string
}>

// Moves the stack original: the current original and its direct members become
// members of the new one, and the new original's own link into the stack is dropped.
export async function promoteStackOriginal(command: StackOriginalCommand) {
  const relationTypeCode = toTrackRelationTypeCode(command.relationTypeCode)
  if (
    updateTestCatalogState((state) => {
      const newOriginal = state.tracks.find(
        (track) => track.id === command.newOriginalTrackId,
      )
      const currentOriginal = state.tracks.find(
        (track) => track.id === command.currentOriginalTrackId,
      )
      if (!newOriginal || !currentOriginal) {
        return state
      }

      // ponytail: test store assumes the product stack types; the server reads collection settings.
      const keptRelations = state.relations.filter(
        (relation) =>
          !(
            relation.sourceLink?.kind === 'track' &&
            relation.sourceLink.id === newOriginal.id &&
            ['versionOf', 'remixOf'].includes(
              toTrackRelationTypeCode(relation.relationType),
            )
          ),
      )
      const reattachedRelations = keptRelations.map((relation) =>
        relation.targetLink?.kind === 'track' &&
        relation.targetLink.id === currentOriginal.id
          ? {
              ...relation,
              target: newOriginal.title,
              targetLink: { kind: 'track' as const, id: newOriginal.id },
            }
          : relation,
      )
      return {
        ...state,
        tracks: state.tracks.map((track) => {
          if (track.id === newOriginal.id) return { ...track, isOriginal: true }
          if (track.id === currentOriginal.id)
            return { ...track, isOriginal: false }
          return track
        }),
        relations: [
          ...reattachedRelations,
          {
            id: crypto.randomUUID(),
            source: currentOriginal.title,
            sourceLink: { kind: 'track', id: currentOriginal.id },
            sourceType: 'Track',
            target: newOriginal.title,
            targetLink: { kind: 'track', id: newOriginal.id },
            targetType: 'Track',
            relationType: relationTypeCode,
            role: '',
            context: '',
            evidence: '',
            linkedEntity: newOriginal.title,
            linkedEntityLink: { kind: 'track', id: newOriginal.id },
            linkedEntityType: 'Track',
            direction: '',
            searchHints: [
              currentOriginal.title,
              newOriginal.title,
              relationTypeCode,
            ],
          },
        ],
      }
    })
  ) {
    return
  }

  await sendJson<TrackRelationDto>(
    '/api/track-relations/stack/original',
    'POST',
    {
      newOriginalTrackId: command.newOriginalTrackId,
      currentOriginalTrackId: command.currentOriginalTrackId,
      type: relationTypeCode,
    },
  )
}

export async function createOwnedItem(item: OwnedItemRecord) {
  if (
    updateTestCatalogState((state) => ({
      ...state,
      ownedItems: [...state.ownedItems, item],
    }))
  ) {
    return item.id
  }

  const created = await sendJson<OwnedItemDto>(
    '/api/owned-items',
    'POST',
    ownedItemRequestPayload(item),
  )
  return created.id
}

export async function updateOwnedItem(item: OwnedItemRecord) {
  if (
    updateTestCatalogState((state) => ({
      ...state,
      ownedItems: state.ownedItems.map((record) =>
        record.id === item.id ? item : record,
      ),
    }))
  ) {
    return
  }

  await sendJson(
    `/api/owned-items/${item.id}`,
    'PUT',
    ownedItemRequestPayload(item),
  )
}

export async function deleteOwnedItem(itemId: string) {
  if (
    updateTestCatalogState((state) => ({
      ...state,
      ownedItems: state.ownedItems.filter((item) => item.id !== itemId),
      relations: state.relations.map((relation) =>
        unlinkRelationRecord(relation, 'ownedItem', itemId),
      ),
    }))
  ) {
    return
  }

  await sendDelete(`/api/owned-items/${itemId}`, `owned-item:${itemId}`)
}

export async function createRelation(relation: RelationRecord) {
  if (
    updateTestCatalogState((state) => ({
      ...state,
      relations: [...state.relations, relation],
    }))
  ) {
    return
  }

  if (
    relation.sourceLink?.kind === 'artist' &&
    relation.targetLink?.kind === 'artist'
  ) {
    await sendJson('/api/artist-relations', 'POST', {
      sourceArtistId: relation.sourceLink.id,
      targetArtistId: relation.targetLink.id,
      type: toArtistRelationTypeCode(relation.relationType),
      startYear: relation.startYear ?? null,
      endYear: relation.endYear ?? null,
    })
    return
  }

  if (
    relation.sourceLink?.kind === 'track' &&
    relation.targetLink?.kind === 'track'
  ) {
    await sendJson('/api/track-relations', 'POST', {
      sourceTrackId: relation.sourceLink.id,
      targetTrackId: relation.targetLink.id,
      type: toTrackRelationTypeCode(relation.relationType),
    })
    return
  }

  throw new Error(
    'Relations must link two existing artists or two existing tracks before saving.',
  )
}

export async function updateRelation(relation: RelationRecord) {
  if (
    updateTestCatalogState((state) => ({
      ...state,
      relations: state.relations.map((record) =>
        record.id === relation.id ? relation : record,
      ),
    }))
  ) {
    return
  }

  if (
    relation.sourceLink?.kind === 'artist' &&
    relation.targetLink?.kind === 'artist'
  ) {
    await sendJson(`/api/artist-relations/${relation.id}`, 'PUT', {
      sourceArtistId: relation.sourceLink.id,
      targetArtistId: relation.targetLink.id,
      type: toArtistRelationTypeCode(relation.relationType),
      startYear: relation.startYear ?? null,
      endYear: relation.endYear ?? null,
    })
    return
  }

  if (
    relation.sourceLink?.kind === 'track' &&
    relation.targetLink?.kind === 'track'
  ) {
    await sendJson(`/api/track-relations/${relation.id}`, 'PUT', {
      sourceTrackId: relation.sourceLink.id,
      targetTrackId: relation.targetLink.id,
      type: toTrackRelationTypeCode(relation.relationType),
    })
    return
  }

  throw new Error(
    'Relations must link two existing artists or two existing tracks before saving.',
  )
}

export async function deleteRelation(relation: RelationRecord) {
  if (
    updateTestCatalogState((state) => ({
      ...state,
      relations: state.relations
        .filter((record) => record.id !== relation.id)
        .map((record) => unlinkRelationRecord(record, 'relation', relation.id)),
    }))
  ) {
    return
  }

  if (
    relation.sourceLink?.kind === 'artist' &&
    relation.targetLink?.kind === 'artist'
  ) {
    await sendDelete(
      `/api/artist-relations/${relation.id}`,
      `artist-relation:${relation.id}`,
    )
    return
  }

  if (
    relation.sourceLink?.kind === 'track' &&
    relation.targetLink?.kind === 'track'
  ) {
    await sendDelete(
      `/api/track-relations/${relation.id}`,
      `track-relation:${relation.id}`,
    )
    return
  }

  throw new Error(
    'Only artist and track relations can be deleted through the API.',
  )
}

function ownedItemRequestPayload(item: OwnedItemRecord) {
  const releaseId = ownedItemReleaseId(item)
  const medium = toMediumRequest(item.medium)
  if (item.physicalDetails && item.mediumType === medium.type) {
    if (medium.type === 'cd')
      medium.discCount = item.physicalDetails.discCount ?? medium.discCount
    if (medium.type === 'vinyl')
      medium.description =
        item.physicalDetails.formatDescription ?? medium.description
    if (medium.type === 'cassette')
      medium.description = item.physicalDetails.tapeType ?? medium.description
    if (medium.type === 'other')
      medium.description = item.physicalDetails.name ?? medium.description
  }
  const isDigital = medium.type === 'digital' || isDigitalOwnedItem(item)

  return {
    releaseId,
    status: toOwnershipStatusCode(item.status),
    medium,
    condition: isDigital ? null : toConditionCode(item.condition),
    storageLocation: isDigital ? null : textOrNull(item.storage),
    note: item.copyNotes.trim(),
  }
}

function textOrNull(value: string | null | undefined) {
  const trimmed = value?.trim() ?? ''

  return trimmed.length > 0 ? trimmed : null
}

function ownedItemReleaseId(item: OwnedItemRecord) {
  const releaseId = item.releaseId ?? item.targetId

  if (!releaseId) {
    throw new Error(
      'Owned items must be linked to an existing release before saving.',
    )
  }

  return releaseId
}
