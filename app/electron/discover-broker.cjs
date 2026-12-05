const { randomUUID } = require('node:crypto')
const { MAX_OUTPUT_TOKENS } = require('./discover-provider.cjs')

const PROGRESS_CHANNEL = 'discweave:discover:progress'

const LIMITS = {
  requestsPerHour: 6,
  maxOutputTokens: MAX_OUTPUT_TOKENS,
  timeoutSeconds: 180,
}

function safeRequestError(error, playlist, aborted) {
  if (aborted)
    return new Error(
      playlist
        ? 'Playlist suggestions were cancelled or timed out'
        : 'Discover was cancelled or timed out',
    )
  if (playlist) {
    const messages = {
      playlist_input_too_large:
        'The matching metadata exceeds the safe AI request size. Narrow your request and try again; no shortlist was silently dropped.',
      ai_quota:
        'AI reached its six-request hourly session limit. Each playlist can use two requests.',
      catalog_incomplete:
        'The catalog changed or returned incomplete metadata. Reload and try again.',
      catalog_too_large:
        'This catalog exceeds the supported 50,000-record retrieval limit. No partial catalog was used.',
    }
    return new Error(
      Object.hasOwn(messages, error?.code)
        ? messages[error.code]
        : 'Playlist suggestions could not complete. Please retry; no playlist has been changed.',
    )
  }
  // Only module-authored errors are surfaced, never provider/transport bodies.
  const safe =
    /^(AI provider |The taste profile |Rate some releases |Catalog verification |Discover )/.test(
      error?.message ?? '',
    )
  return new Error(
    safe
      ? error.message
      : 'Discover could not complete the request. Your previous results are unchanged.',
  )
}

// Generation stages are reported to the requesting window so the renderer can
// show where a long request is; payloads carry counts only, never metadata.
function progressReporter(webContents) {
  return (stage, detail = {}) => {
    if (!webContents?.send || webContents.isDestroyed?.()) return
    webContents.send(PROGRESS_CHANNEL, { stage, ...detail })
  }
}

function createDiscoverBroker({ vault, provider, backend, now = Date.now }) {
  let active = null
  let playlistSender = null
  let requests = []

  function requireAvailableRequest() {
    requests = requests.filter((time) => time > now() - 3600000)
    if (requests.length >= LIMITS.requestsPerHour)
      throw Object.assign(
        new Error('Discover reached its six-request hourly session limit'),
        { code: 'ai_quota' },
      )
  }

  function consumeRequest(signal) {
    signal.throwIfAborted()
    requireAvailableRequest()
    requests.push(now())
  }

  function cancel() {
    active?.abort()
  }
  async function status() {
    return { ...(await vault.status()), limits: LIMITS }
  }

  async function run(webContents, action, playlist = false) {
    if (active) throw new Error('A Discover request is already running')
    const controller = new AbortController()
    active = controller
    playlistSender = playlist ? webContents : null
    const timer = setTimeout(
      () => controller.abort(),
      LIMITS.timeoutSeconds * 1000,
    )
    const onDestroyed = () => controller.abort()
    webContents?.once?.('destroyed', onDestroyed)
    const onNavigation = (_event, _url, _isInPlace, isMainFrame) => {
      if (isMainFrame) controller.abort()
    }
    webContents?.on?.('did-start-navigation', onNavigation)
    try {
      const credentials = await vault.credentials()
      if (webContents?.isDestroyed?.()) controller.abort()
      controller.signal.throwIfAborted()
      if (playlist ? !credentials : !credentials?.consented)
        throw new Error(
          'Discover requires a configured AI provider and consent to metadata sharing',
        )
      requireAvailableRequest()
      const result = await action(credentials, controller.signal, () =>
        consumeRequest(controller.signal),
      )
      controller.signal.throwIfAborted()
      return result
    } catch (error) {
      throw safeRequestError(error, playlist, controller.signal.aborted)
    } finally {
      clearTimeout(timer)
      webContents?.removeListener?.('destroyed', onDestroyed)
      webContents?.removeListener?.('did-start-navigation', onNavigation)
      if (active === controller) {
        active = null
        playlistSender = null
      }
    }
  }

  return {
    status,
    // Playlist consent is validated for every request by its own broker.
    runPlaylist: (sender, action) => run(sender, action, true),
    cancelPlaylist: (sender) => {
      if (sender && playlistSender === sender) active?.abort()
    },
    save: async (request) => {
      cancel()
      await vault.save(request)
      return await status()
    },
    remove: async (request) => {
      cancel()
      await vault.remove(request)
      return await status()
    },
    cancel,
    test: (sender) =>
      run(sender, (credentials, signal, beforeRequest) =>
        provider.test(credentials, signal, beforeRequest),
      ),
    generate: (sender, request) => {
      const query = profileQuery(request)
      const report = progressReporter(sender)
      return run(sender, async (credentials, signal, beforeRequest) => {
        report('catalog')
        const catalogStatus = await backend(
          sender,
          '/api/settings/integrations/discogs',
          { signal },
        )
        signal.throwIfAborted()
        if (
          catalogStatus?.configured !== true ||
          catalogStatus?.enabled !== true
        ) {
          throw new Error(
            'Discover requires a configured Discogs connection before generation',
          )
        }
        report('profile')
        const profile = await backend(
          sender,
          `/api/discover/profile?${query}`,
          { signal },
        )
        signal.throwIfAborted()
        report('model', { examples: exampleCount(profile) })
        const leads = await provider.generate(
          credentials,
          profile,
          request.mode,
          signal,
          beforeRequest,
        )
        signal.throwIfAborted()
        report('verify', { leads: leads.length })
        return await backend(sender, '/api/discover/resolve', {
          signal,
          body: { profileToken: profile.profileToken, leads },
        })
      })
    },
  }
}

function exampleCount(profile) {
  return Array.isArray(profile?.examples)
    ? Math.min(profile.examples.length, 40)
    : 0
}

function profileQuery(request) {
  if (!['familiar', 'adventurous'].includes(request?.mode))
    throw new Error('Discover mode is invalid')
  const query = new URLSearchParams({ seed: randomUUID(), mode: request.mode })
  for (const key of ['releaseId', 'trackId']) {
    if (request[key] === undefined) continue
    if (
      typeof request[key] !== 'string' ||
      !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(request[key])
    )
      throw new Error('Discover source is invalid')
    query.set(key, request[key])
  }
  if (request.releaseId && request.trackId)
    throw new Error('Discover accepts only one contextual source')
  return query
}

module.exports = { createDiscoverBroker, LIMITS, PROGRESS_CHANNEL }
