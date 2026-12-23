import { durationPartsToText } from '../catalog/durationFormat'
import { toCreditRole } from '../catalog/creditRoles'
import type { ArtistRecord } from '../artists/artistsData'
import {
  createManualRecordId,
  splitCommaList,
  textOrFallback,
} from '../manualEntry/manualEntryUtils'
import type { TrackRecord } from '../tracks/tracksData'
import type {
  OwnedCopy,
  ReleaseArtistCredit,
  ReleaseLabel,
  ReleaseRecord,
  ReleaseTracklistSubmissionRow,
} from './releasesData'
import {
  type CollectionItemDraft,
  type DraftTrackRow,
  type EditableArtistCredit,
  type EditableReleaseLabel,
} from './ReleaseEntryFormTypes'
import {
  draftTrackPosition,
  isDraftTrackIncluded,
  newDraftTrackPosition,
  releaseArtistCreditFromEditableCredit,
  releaseLabelDisplay,
} from './releaseFormHelpers'

type BuildReleaseSubmissionInput = {
  artists: ArtistRecord[]
  collectionItems: CollectionItemDraft[]
  draftTracks: DraftTrackRow[]
  effectiveArtistCredits: EditableArtistCredit[]
  effectiveLabels: EditableReleaseLabel[]
  externalSources?: ReleaseRecord['externalSources']
  genres: string[]
  initialRelease?: ReleaseRecord
  isVariousArtists: boolean
  notOnLabel: boolean
  releaseNotes: string
  releaseDate: string
  tags: string
  title: string
  tracks: TrackRecord[]
  type: string
  year: string
}

export function buildReleaseSubmission({
  artists,
  collectionItems,
  draftTracks,
  effectiveArtistCredits,
  effectiveLabels,
  externalSources,
  genres,
  initialRelease,
  isVariousArtists,
  notOnLabel,
  releaseNotes,
  releaseDate,
  tags,
  title,
  tracks,
  type,
  year,
}: BuildReleaseSubmissionInput) {
  const releaseTitle = title.trim()
  const resolvedArtistCredits = isVariousArtists
    ? []
    : effectiveArtistCredits
        .map((credit) => releaseArtistCreditFromEditableCredit(credit, artists))
        .filter((credit) => credit.artist.length > 0)
  const resolvedLabels: ReleaseLabel[] = notOnLabel
    ? []
    : effectiveLabels
        .map(
          (label): ReleaseLabel => ({
            name: label.label.trim(),
            catalogNumber: label.catalogNumber.trim() || undefined,
            hasNoCatalogNumber: label.hasNoCatalogNumber,
          }),
        )
        .filter((label) => label.name.length > 0)
  const displayArtist = isVariousArtists
    ? 'Various Artists'
    : resolvedArtistCredits
        .filter(hasMainArtistRole)
        .map((credit) => credit.artist)
        .join(', ') ||
      resolvedArtistCredits.map((credit) => credit.artist).join(', ')
  const displayLabel = notOnLabel
    ? 'Not On Label'
    : resolvedLabels.map(releaseLabelDisplay).join(', ') || 'Unknown label'
  const firstMainArtist = resolvedArtistCredits.find(hasMainArtistRole)
  const releaseId =
    initialRelease?.id ?? createManualRecordId('release', releaseTitle)
  const previousCopiesById = new Map(
    (initialRelease?.ownedCopies ?? []).map((copy) => [copy.id, copy]),
  )
  const ownedCopies: OwnedCopy[] = collectionItems
    .filter(
      (item) =>
        item.medium.trim().length > 0 ||
        item.status.trim().length > 0 ||
        item.note.trim().length > 0,
    )
    .map((item, index) => {
      const previousCopy = previousCopiesById.get(item.id)
      const medium = item.medium.trim()
      const status = item.status

      return {
        id:
          item.id ||
          createManualRecordId('release-copy', `${releaseTitle}-${index + 1}`),
        medium: textOrFallback(medium, 'Other'),
        status: status || 'Owned',
        storage: previousCopy?.storage ?? '',
        condition: previousCopy?.condition ?? '',
        note: item.note.trim(),
      }
    })
  const release: ReleaseRecord = {
    id: releaseId,
    title: releaseTitle,
    artistId: firstMainArtist?.artistId,
    artist: displayArtist || 'Unknown artist',
    artistCredits: resolvedArtistCredits,
    type,
    year: textOrFallback(year, 'Unknown year'),
    releaseDate: releaseDate.trim() || undefined,
    label: displayLabel,
    labels: resolvedLabels,
    isVariousArtists,
    notOnLabel,
    genres,
    tags: splitCommaList(tags),
    releaseNotes,
    ownedCopies,
    externalSources,
  }
  const includedDraftTracks = draftTracks.filter(isDraftTrackIncluded)
  const submittedTracklist = includedDraftTracks.map(
    (track, index): ReleaseTracklistSubmissionRow => {
      const linkedTrack = track.existingTrackId
        ? tracks.find((candidate) => candidate.id === track.existingTrackId)
        : undefined
      const resolvedTrackCredits = track.artistCredits
        .map((credit): ReleaseArtistCredit => {
          const existingArtist = artists.find(
            (artist) => artist.id === credit.artistId,
          )
          const roles = credit.roles.length > 0 ? credit.roles : [credit.role]

          return {
            artistId: existingArtist?.id,
            artist: existingArtist?.name ?? credit.artist.trim(),
            role: toCreditRole(roles[0]),
            roles: roles.map(toCreditRole),
          }
        })
        .filter((credit) => credit.artist.length > 0)
      const trackTitle = textOrFallback(
        track.title.trim(),
        linkedTrack?.title ?? '',
      )
      const trackDuration = textOrFallback(
        durationPartsToText(track.durationParts),
        linkedTrack?.duration ?? 'Unknown duration',
      )

      return {
        ...(track.releaseOnly && !linkedTrack
          ? { trackMode: 'releaseOnly' as const }
          : {}),
        trackId: linkedTrack?.id,
        title: trackTitle,
        hasNoTitle: track.hasNoTitle,
        position: initialRelease
          ? draftTrackPosition(track, index)
          : newDraftTrackPosition(index),
        disc: textOrUndefined(track.disc),
        side: textOrUndefined(track.side),
        duration: trackDuration,
        versionYear: linkedTrack ? track.versionYear.trim() || undefined : '',
        inheritReleaseArtistCredits: track.inheritReleaseArtistCredits,
        artistCredits: resolvedTrackCredits,
      }
    },
  )
  const releaseWithTracklist: ReleaseRecord = {
    ...release,
    tracklist: submittedTracklist.map((track, index) => ({
      trackId: track.trackId,
      isReleaseOnly: track.trackMode === 'releaseOnly',
      title: track.title,
      hasNoTitle: track.hasNoTitle,
      position: track.position || String(index + 1),
      disc: track.disc,
      side: track.side,
      duration: track.duration,
      artistCredits: track.artistCredits,
    })),
  }
  const submittedTracks = includedDraftTracks
    .filter((track) => !track.releaseOnly || Boolean(track.existingTrackId))
    .map((track, index): TrackRecord => {
      const trackPosition = initialRelease
        ? draftTrackPosition(track, index)
        : newDraftTrackPosition(index)
      const disc = textOrUndefined(track.disc)
      const side = textOrUndefined(track.side)
      const resolvedTrackCredits = track.artistCredits
        .map((credit): ReleaseArtistCredit => {
          const existingArtist = artists.find(
            (artist) => artist.id === credit.artistId,
          )
          const roles = credit.roles.length > 0 ? credit.roles : [credit.role]

          return {
            artistId: existingArtist?.id,
            artist: existingArtist?.name ?? credit.artist.trim(),
            role: toCreditRole(roles[0]),
            roles: roles.map(toCreditRole),
          }
        })
        .filter((credit) => credit.artist.length > 0)
      const linkedTrack = track.existingTrackId
        ? tracks.find((candidate) => candidate.id === track.existingTrackId)
        : undefined
      const trackTitle = track.title.trim()
      const trackDuration = textOrFallback(
        durationPartsToText(track.durationParts),
        linkedTrack?.duration ?? 'Unknown duration',
      )
      if (linkedTrack) {
        return {
          ...linkedTrack,
          title: textOrFallback(trackTitle, linkedTrack.title),
          hasNoTitle: trackTitle ? track.hasNoTitle : linkedTrack.hasNoTitle,
          versionYear: track.versionYear.trim() || undefined,
          duration: trackDuration,
          inheritReleaseArtistCredits: track.inheritReleaseArtistCredits,
          releaseTrackArtistCredits:
            releaseArtistCreditsToTrackCredits(resolvedTrackCredits),
          credits: mergedTrackCredits(
            track.inheritReleaseArtistCredits && !isVariousArtists
              ? resolvedArtistCredits.filter(hasMainArtistRole)
              : [],
            [
              ...linkedTrack.credits,
              ...releaseArtistCreditsToTrackCredits(resolvedTrackCredits),
            ],
          ),
          trackNumber: trackPosition,
          disc,
          side,
          releaseAppearances: [
            ...linkedTrack.releaseAppearances.filter(
              (appearance) => appearance.releaseId !== release.id,
            ),
            {
              releaseId: release.id,
              coverImage: release.coverImage,
              releaseTitle: release.title,
              releaseArtist: release.artist,
              year: release.year,
              label: release.label,
              position: trackPosition,
              disc,
              side,
              duration: trackDuration,
            },
          ],
        }
      }

      const effectiveTrackCredits =
        track.inheritReleaseArtistCredits && !isVariousArtists
          ? mergeReleaseArtistCredits([
              ...resolvedArtistCredits.filter(hasMainArtistRole),
              ...resolvedTrackCredits,
            ])
          : resolvedTrackCredits
      const trackArtist =
        effectiveTrackCredits.map((credit) => credit.artist).join(', ') ||
        displayArtist
      return {
        id: createManualRecordId('track', `${releaseTitle}-${trackTitle}`),
        title: trackTitle,
        hasNoTitle: track.hasNoTitle,
        artistId: effectiveTrackCredits[0]?.artistId,
        artist: trackArtist,
        release: {
          id: release.id,
          title: release.title,
          artist: release.artist,
          year: release.year,
          label: release.label,
        },
        trackNumber: trackPosition,
        disc,
        side,
        versionYear: track.versionYear.trim() || undefined,
        duration: trackDuration,
        relationHint: 'Manual track draft with incomplete metadata.',
        tags: ['manual entry'],
        inheritReleaseArtistCredits: track.inheritReleaseArtistCredits,
        credits: effectiveTrackCredits.map((credit) => ({
          artistId: credit.artistId,
          role: credit.role,
          roles: credit.roles,
          artist: credit.artist,
          scope: '',
        })),
        releaseAppearances: [
          {
            releaseId: release.id,
            coverImage: release.coverImage,
            releaseTitle: release.title,
            releaseArtist: release.artist,
            year: release.year,
            label: release.label,
            position: trackPosition,
            disc,
            side,
            duration: trackDuration,
          },
        ],
        relations: [],
        digitalFiles: [],
      }
    })

  return { release: releaseWithTracklist, submittedTracks, submittedTracklist }
}

function releaseArtistCreditsToTrackCredits(
  credits: ReleaseArtistCredit[],
): TrackRecord['credits'] {
  return credits.map((credit) => ({
    artistId: credit.artistId,
    role: credit.role,
    roles: credit.roles,
    artist: credit.artist,
    scope: '',
  }))
}

function mergeReleaseArtistCredits(credits: ReleaseArtistCredit[]) {
  return [
    ...new Map(
      credits.map((credit) => [
        `${credit.artistId ?? credit.artist}:${(credit.roles ?? [credit.role]).join('|')}`,
        credit,
      ]),
    ).values(),
  ]
}

function mergedTrackCredits(
  inheritedCredits: ReleaseArtistCredit[],
  explicitCredits: TrackRecord['credits'],
) {
  const inheritedTrackCredits =
    releaseArtistCreditsToTrackCredits(inheritedCredits)
  const creditsByIdentity = new Map<string, TrackRecord['credits'][number]>()

  for (const credit of [...inheritedTrackCredits, ...explicitCredits]) {
    const identity = `${credit.artistId ?? credit.artist}:${(credit.roles ?? [credit.role]).join('|')}`
    const existingCredit = creditsByIdentity.get(identity)
    const scope = credit.scope.trim() || existingCredit?.scope.trim() || ''

    creditsByIdentity.set(identity, { ...credit, scope })
  }

  return [...creditsByIdentity.values()]
}

function textOrUndefined(value: string) {
  const trimmed = value.trim()

  return trimmed.length > 0 ? trimmed : undefined
}

function hasMainArtistRole(credit: ReleaseArtistCredit) {
  return (
    credit.roles && credit.roles.length > 0 ? credit.roles : [credit.role]
  ).includes('Main artist')
}
