// Electron rejects ipcRenderer.invoke with the main-process message wrapped in
// "Error invoking remote method '<channel>': Error: <message>". Only messages
// authored by the Discover modules are shown; anything else, such as a file
// system error from secure storage, keeps the caller's generic fallback.
const REMOTE_ERROR =
  /^Error invoking remote method '[^']+': (?:\w*Error: )?(.+)$/s
const SAFE_MESSAGE =
  /^(AI provider |The taste profile |Rate some releases |Catalog verification |Discover |Enter a valid |Choose a supported AI provider|Could not save the key)/

export type DiscoverErrorKind =
  | 'consent'
  | 'discogs'
  | 'quota'
  | 'timeout'
  | 'ratings'
  | 'provider'
  | 'other'

export type DiscoverError = { kind: DiscoverErrorKind; message: string }

export function remoteErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  const remote = REMOTE_ERROR.exec(message)?.[1]?.trim() ?? ''
  return SAFE_MESSAGE.test(remote) ? remote : ''
}

export function consentMessage(destination: string) {
  return `Metadata sharing with ${destination} is not allowed yet. Tick “I allow Discover to send this metadata” in Recommendation settings and save.`
}

export function describeDiscoverError(
  error: unknown,
  destination: string,
  fallback: string,
): DiscoverError {
  const remote = remoteErrorMessage(error)
  if (!remote) return { kind: 'other', message: fallback }
  if (/consent to metadata sharing/i.test(remote))
    return { kind: 'consent', message: consentMessage(destination) }
  if (/Discogs connection/i.test(remote))
    return {
      kind: 'discogs',
      message:
        'Discogs is not connected. Configure it in Settings → Integrations, then try again.',
    }
  if (/hourly session limit/i.test(remote))
    return {
      kind: 'quota',
      message:
        'Discover reached its limit of six AI requests per hour in this app session. Try again later.',
    }
  if (/cancelled or timed out/i.test(remote))
    return {
      kind: 'timeout',
      message: `${destination} did not answer in time. Try again, or choose a faster model in Recommendation settings.`,
    }
  if (/^Rate some releases/i.test(remote))
    return { kind: 'ratings', message: sentence(remote) }
  if (/output limit/i.test(remote))
    return {
      kind: 'provider',
      message: /reasoning/i.test(remote)
        ? `The ${destination} model spent its whole output budget on reasoning and never wrote an answer. Try again, or choose a model without thinking mode in Recommendation settings.`
        : `The ${destination} model ran out of output tokens before finishing. Try again, or choose another model in Recommendation settings.`,
    }
  if (/^AI provider /i.test(remote))
    return {
      kind: 'provider',
      message: `${sentence(remote.replace(/^AI provider/i, destination))} Check the key and model in Recommendation settings.`,
    }
  return { kind: 'other', message: sentence(remote) }
}

function sentence(text: string) {
  return /[.!?]$/.test(text) ? text : `${text}.`
}
