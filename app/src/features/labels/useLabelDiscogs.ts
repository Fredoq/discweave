import { useEffect, useRef, useState } from 'react'
import { createRecommendedReleaseDraft } from '../discover/discoverApi'
import { recommendedReleaseError } from '../discover/recommendedReleaseError'
import {
  catalogRowKey,
  withAddedCatalogNumber,
  withConfirmedMatch,
  withPreviousRows,
} from './labelDiscogsModel'
import {
  labelDiscogsApi,
  type DiscogsLabelCandidate,
  type LabelDiscogsPage,
  type LabelDiscogsPreferences,
  type LabelDiscogsRelease,
} from './labelDiscogsApi'

type CatalogNumberTarget = {
  releaseId: string
  // Set when the number is already recorded, so only the match is confirmed.
  confirms?: string
  title: string
  catalogNumber: string
}
type AddedCatalogNumber = CatalogNumberTarget & {
  previousItems: LabelDiscogsRelease[]
}

export function useLabelDiscogs(
  labelId: string,
  onNavigate: (url: string) => boolean,
  onCatalogChanged: () => void,
) {
  const [preferences, setPreferences] =
    useState<LabelDiscogsPreferences | null>(null)
  const [candidates, setCandidates] = useState<DiscogsLabelCandidate[]>([])
  const [searchTotal, setSearchTotal] = useState<number | null>(null)
  const [searched, setSearched] = useState(false)
  const [items, setItems] = useState<LabelDiscogsRelease[]>([])
  const [page, setPage] = useState<LabelDiscogsPage | null>(null)
  const [loadedCount, setLoadedCount] = useState(0)
  const [pending, setPending] = useState(true)
  const [error, setError] = useState('')
  const [failedReleaseId, setFailedReleaseId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [addedNumber, setAddedNumber] = useState<AddedCatalogNumber | null>(
    null,
  )
  const [cancelled, setCancelled] = useState(false)
  const active = useRef<AbortController | null>(null)
  const mounted = useRef(false)
  const draftKeys = useRef(new Map<string, string>())

  async function run(
    action: (signal: AbortSignal) => Promise<void>,
    failure: string | ((error: unknown) => string),
    keepFeedback = false,
  ) {
    if (active.current) return false
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setError('')
    setFailedReleaseId(null)
    setCancelled(false)
    if (!keepFeedback) {
      setNotice('')
      setAddedNumber(null)
    }
    try {
      await action(controller.signal)
      return mounted.current && !controller.signal.aborted
    } catch (error) {
      if (mounted.current && !controller.signal.aborted)
        setError(typeof failure === 'string' ? failure : failure(error))
      return false
    } finally {
      if (active.current === controller) active.current = null
      if (mounted.current && !controller.signal.aborted) setPending(false)
    }
  }

  function acceptPage(
    next: LabelDiscogsPage,
    signal: AbortSignal,
    expectedLabelId: string,
    expectedPage: number,
    replace = false,
  ) {
    if (signal.aborted || !mounted.current) return
    if (next.discogsLabelId !== expectedLabelId || next.page !== expectedPage) {
      throw new Error('Catalog selection or page changed; reload preferences')
    }
    setPage(next)
    setLoadedCount((previous) =>
      replace ? next.items.length : previous + next.items.length,
    )
    setItems((previous) => [
      ...new Map(
        (replace ? next.items : [...previous, ...next.items]).map((item) => [
          catalogRowKey(item),
          item,
        ]),
      ).values(),
    ])
  }

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    active.current = controller
    void (async () => {
      try {
        const next = await labelDiscogsApi.preferences(
          labelId,
          controller.signal,
        )
        if (!mounted.current || controller.signal.aborted) return
        setPreferences(next)
        if (next.discogsLabelId)
          acceptPage(
            await labelDiscogsApi.page(labelId, 1, controller.signal),
            controller.signal,
            next.discogsLabelId,
            1,
            true,
          )
      } catch {
        if (mounted.current && !controller.signal.aborted)
          setError(
            'The Discogs catalog could not be loaded. Check Discogs in Settings and retry.',
          )
      } finally {
        if (active.current === controller) active.current = null
        if (mounted.current && !controller.signal.aborted) setPending(false)
      }
    })()
    return () => {
      mounted.current = false
      active.current?.abort()
      active.current = null
    }
  }, [labelId])

  // An automatic load must not take away the Undo of a number just added.
  const loadMore = (automatic = false) =>
    run(
      async (signal) => {
        acceptPage(
          await labelDiscogsApi.page(labelId, (page?.page ?? 0) + 1, signal),
          signal,
          preferences?.discogsLabelId ?? '',
          (page?.page ?? 0) + 1,
        )
      },
      'More releases could not be loaded. Previous results are unchanged. Use Retry catalog to reload the saved selection and pages.',
      automatic,
    )

  const search = (query: string) =>
    run(async (signal) => {
      setCandidates([])
      setSearchTotal(null)
      setSearched(false)
      const result = await labelDiscogsApi.search(labelId, query.trim(), signal)
      if (signal.aborted) return
      setCandidates(result.items)
      setSearchTotal(result.total)
      setSearched(true)
    }, 'Labels could not be searched. Check Discogs in Settings and retry.')

  const save = (discogsLabelId: string | null, prefixes: string[]) =>
    run(async (signal) => {
      const next = await labelDiscogsApi.save(
        labelId,
        discogsLabelId,
        prefixes,
        signal,
      )
      if (signal.aborted) return
      setPreferences(next)
      setNotice('Catalog preferences saved for this label.')
      if (preferences?.discogsLabelId !== next.discogsLabelId || !page) {
        setItems([])
        setPage(null)
        setLoadedCount(0)
        if (next.discogsLabelId)
          acceptPage(
            await labelDiscogsApi.page(labelId, 1, signal),
            signal,
            next.discogsLabelId,
            1,
            true,
          )
        if (signal.aborted || !mounted.current) return
        setCandidates([])
        setSearchTotal(null)
        setSearched(false)
      }
    }, 'Catalog preferences or releases could not be loaded. Retry to check the saved selection.')

  const retry = () =>
    run(async (signal) => {
      const next = await labelDiscogsApi.preferences(labelId, signal)
      if (signal.aborted) return
      setPreferences(next)
      if (
        preferences?.discogsLabelId !== next.discogsLabelId ||
        !next.discogsLabelId
      ) {
        setItems([])
        setPage(null)
        setLoadedCount(0)
      }
      if (next.discogsLabelId)
        acceptPage(
          await labelDiscogsApi.page(labelId, 1, signal),
          signal,
          next.discogsLabelId,
          1,
          true,
        )
    }, 'The Discogs catalog could not be loaded. Check Discogs in Settings and retry.')

  const wanted = (externalId: string) =>
    run(
      async (signal) => {
        let key = draftKeys.current.get(externalId)
        if (!key) {
          key = crypto.randomUUID()
          draftKeys.current.set(externalId, key)
        }
        const session = await createRecommendedReleaseDraft(
          externalId,
          key,
          signal,
        )
        if (signal.aborted || !mounted.current) return
        const draft = session.drafts?.[0]
        if (!draft) throw new Error('Missing review draft')
        const params = new URLSearchParams({
          session: session.id,
          draft: draft.id,
          fromLabel: labelId,
        })
        setNotice(
          'Check the release in Imports, then add it to Wanted or to your collection.',
        )
        onNavigate(`/imports?${params.toString()}`)
      },
      (error) => {
        setFailedReleaseId(externalId)
        return recommendedReleaseError(error)
      },
    )

  const addNumber = (target: CatalogNumberTarget) =>
    run(async (signal) => {
      const { releaseId, catalogNumber } = target
      const result = await labelDiscogsApi.addNumber(
        labelId,
        releaseId,
        catalogNumber,
        signal,
      )
      onCatalogChanged()
      if (signal.aborted || !mounted.current) return
      setItems(
        withAddedCatalogNumber(
          items,
          releaseId,
          catalogNumber,
          result.catalogNumbers,
        ),
      )
      if (result.changed) setAddedNumber({ ...target, previousItems: items })
      else setNotice(`${catalogNumber} is already on ${target.title}.`)
    }, 'The catalog number was not added. Reload the catalog and try again.')

  const confirmMatch = (target: CatalogNumberTarget, externalId: string) =>
    run(async (signal) => {
      await labelDiscogsApi.confirmMatch(
        labelId,
        target.releaseId,
        externalId,
        signal,
      )
      if (signal.aborted || !mounted.current) return
      setItems(withConfirmedMatch(items, target.releaseId, externalId))
      setAddedNumber({ ...target, previousItems: items })
    }, 'The match was not saved. Reload the catalog and try again.')

  const undoMatch = (added: AddedCatalogNumber, externalId: string) =>
    run(async (signal) => {
      await labelDiscogsApi.undoMatch(
        labelId,
        added.releaseId,
        externalId,
        signal,
      )
      if (signal.aborted || !mounted.current) return
      setItems((current) => withPreviousRows(current, added.previousItems))
      setNotice(
        `${added.catalogNumber} is no longer matched to ${added.title}.`,
      )
    }, 'The match was not removed. Reload the catalog and try again.')

  const undoNumber = (added: AddedCatalogNumber) =>
    run(async (signal) => {
      await labelDiscogsApi.undoNumber(
        labelId,
        added.releaseId,
        added.catalogNumber,
        signal,
      )
      onCatalogChanged()
      if (signal.aborted || !mounted.current) return
      setItems((current) => withPreviousRows(current, added.previousItems))
      setNotice(`${added.catalogNumber} removed from ${added.title}.`)
    }, 'The catalog number was not removed. You can remove it by editing the release.')

  function cancel() {
    active.current?.abort()
    active.current = null
    setPending(false)
    setCancelled(true)
    setNotice(
      'Request cancelled. Saved preferences, catalog numbers or review drafts may already exist; retry to check.',
    )
  }

  return {
    preferences,
    candidates,
    searchTotal,
    searched,
    items,
    page,
    loadedCount,
    pending,
    cancelled,
    error,
    failedReleaseId,
    notice,
    addedNumber,
    // Both settle a row; only a missing number changes the release itself.
    addNumber: (target: CatalogNumberTarget) =>
      target.confirms
        ? confirmMatch(target, target.confirms)
        : addNumber(target),
    undoNumber: (added: AddedCatalogNumber) =>
      added.confirms ? undoMatch(added, added.confirms) : undoNumber(added),
    resetSearch: () => {
      setCandidates([])
      setSearchTotal(null)
      setSearched(false)
      setError('')
    },
    search,
    save,
    retry,
    loadMore,
    wanted,
    cancel,
  }
}
