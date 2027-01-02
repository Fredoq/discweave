import { useEffect, useMemo, useState } from 'react'
import {
  findImportTrackMatches,
  type CatalogDictionaries,
  type ExternalMetadataReleaseDetailDto,
  type TrackMatch,
} from '../catalog/catalogApi'
import { importCreditsFromDiscogsCredits } from './importDiscogsApply'
import { skipServerImportRequests } from './importHelpers'

const noMatches: TrackMatch[][] = []

/** Collection tracks for each row of a Discogs tracklist, in its order. */
export function useDiscogsCollectionMatches(
  discogsDraft: ExternalMetadataReleaseDetailDto['draft'],
  dictionaries: CatalogDictionaries,
  isNeeded: boolean,
) {
  const [matches, setMatches] = useState(noMatches)
  const isEnabled = isNeeded && !skipServerImportRequests()
  const request = useMemo(
    () => JSON.stringify(matchRequest(discogsDraft, dictionaries)),
    [dictionaries, discogsDraft],
  )

  useEffect(() => {
    if (!isEnabled) return
    let isCurrent = true
    findImportTrackMatches(
      JSON.parse(request) as ReturnType<typeof matchRequest>,
    ).then(
      (found) => {
        if (isCurrent) setMatches(found)
      },
      () => {
        // Suggestions are optional; the collection can still be searched.
        if (isCurrent) setMatches(noMatches)
      },
    )
    return () => {
      isCurrent = false
    }
  }, [isEnabled, request])

  return matches
}

function matchRequest(
  discogsDraft: ExternalMetadataReleaseDetailDto['draft'],
  dictionaries: CatalogDictionaries,
) {
  return {
    isVariousArtists: false,
    artistCredits: importCreditsFromDiscogsCredits(
      discogsDraft.artistCredits,
      [],
      dictionaries,
    ),
    tracks: discogsDraft.tracklist.map((track) => {
      const artistCredits = importCreditsFromDiscogsCredits(
        track.artistCredits,
        [],
        dictionaries,
      )
      return {
        title: track.title,
        durationSeconds: track.durationSeconds ?? null,
        artistCredits,
        inheritReleaseArtistCredits: !artistCredits.some(
          ({ role }) => role === 'mainArtist',
        ),
      }
    }),
  }
}
