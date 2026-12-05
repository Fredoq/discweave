import { useEffect, useId, useRef, useState } from 'react'
import type { SettingsMode } from '../settings/settingsModel'
import { ViewModeSwitch } from '../settings/settingsShared'
import { aiProvider, aiProviderDestination } from './aiProviders'
import { DiscoverConnectionFields } from './DiscoverConnectionFields'
import { discoverBridge } from './discoverApi'
import { consentMessage, describeDiscoverError } from './discoverErrors'
import type {
  AiProvider,
  DiscoverBridge,
  DiscoverStatus,
} from './discoverTypes'
import './discover-settings.css'

export function DiscoverSettings({
  onModeChange,
  focusConsent = false,
}: Readonly<{
  onModeChange?: (mode: SettingsMode) => void
  focusConsent?: boolean
}>) {
  const bridge = discoverBridge()
  const disclosureId = useId()
  const billingId = useId()
  const noteId = useId()
  const [status, setStatus] = useState<DiscoverStatus | null>(null)
  const [provider, setProvider] = useState<AiProvider>('openai')
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [consented, setConsented] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [consentAttention, setConsentAttention] = useState(false)
  const mounted = useRef(false)
  const busy = useRef(false)
  const consentInput = useRef<HTMLInputElement>(null)
  // Only the first status load after opening may jump to the consent box.
  const focusOnOpen = useRef(focusConsent)

  useEffect(() => {
    mounted.current = true
    let current = true
    void bridge
      ?.status()
      .then((next) => {
        if (!current) return
        setStatus(next)
        selectProvider(next.provider, next)
        if (focusOnOpen.current && next.configured && !next.consented)
          revealConsent()
      })
      .catch(() => {
        if (current) setMessage('Recommendation settings could not be loaded.')
      })
    return () => {
      current = false
      mounted.current = false
    }
  }, [bridge])

  // Brings the consent checkbox into view and focus so it cannot be missed.
  function revealConsent() {
    setConsentAttention(true)
    requestAnimationFrame(() => {
      const input = consentInput.current
      input?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      input?.focus({ preventScroll: true })
    })
  }

  // Each provider keeps its own saved model, endpoint and consent.
  function selectProvider(next: AiProvider, from: DiscoverStatus | null) {
    const saved = from?.providers[next]
    setProvider(next)
    setApiKey('')
    setModel(saved?.model ?? '')
    setBaseUrl(saved?.baseUrl ?? '')
    setConsented(saved?.consented ?? false)
  }

  // Consent covers one destination: a different custom endpoint must be
  // approved again before it can receive metadata.
  function changeBaseUrl(next: string) {
    setBaseUrl(next)
    const savedUrl = status?.providers.custom.baseUrl ?? ''
    if (sameEndpoint(next, savedUrl)) {
      setConsented(status?.providers.custom.consented ?? false)
    } else {
      setConsented(false)
    }
  }

  async function perform(action: 'save' | 'remove' | 'test') {
    if (!bridge || busy.current) return
    if (action === 'test' && saved && !saved.consented) {
      setMessage(consentMessage(destination))
      revealConsent()
      return
    }
    busy.current = true
    setPending(true)
    setMessage('')
    const key = apiKey
    setApiKey('')
    try {
      const text =
        action === 'test'
          ? (await bridge.test()).message
          : await persist(bridge, action, key)
      if (mounted.current && text) setMessage(text)
    } catch (error) {
      if (!mounted.current) return
      const described = describeDiscoverError(
        error,
        destination,
        'The operation could not be completed. Check your settings and try again.',
      )
      setMessage(described.message)
      if (described.kind === 'consent') revealConsent()
    } finally {
      busy.current = false
      if (mounted.current) setPending(false)
    }
  }

  async function persist(
    target: DiscoverBridge,
    action: 'save' | 'remove',
    key: string,
  ) {
    if (action === 'remove') {
      const next = await target.remove({ provider })
      if (!mounted.current) return ''
      setStatus(next)
      selectProvider(next.provider, next)
      return `${aiProvider(provider).label} connection removed.`
    }
    const next = await target.save({
      provider,
      apiKey: key,
      model: model.trim(),
      consented,
      ...(provider === 'custom' ? { baseUrl: baseUrl.trim() } : {}),
    })
    if (!mounted.current) return ''
    setStatus(next)
    selectProvider(provider, next)
    if (!consented) {
      setConsentAttention(true)
      return `Settings saved, but Discover stays off until you allow metadata sharing with ${destination}.`
    }
    setConsentAttention(false)
    return 'Recommendation settings saved. Discover is ready.'
  }

  const option = aiProvider(provider)
  const saved = status?.providers[provider]
  const active = status?.provider === provider
  const destination = aiProviderDestination(provider, baseUrl)
  const canSave =
    !pending &&
    Boolean(status) &&
    Boolean(model.trim()) &&
    (provider !== 'custom' || Boolean(baseUrl.trim())) &&
    (!option.keyRequired ||
      Boolean(apiKey.trim()) ||
      saved?.configured === true)

  return (
    <section className="discover-settings" aria-label="Recommendation settings">
      {onModeChange ? (
        <div className="settings-mode-row">
          <ViewModeSwitch mode="recommendations" onModeChange={onModeChange} />
        </div>
      ) : null}
      <div className="panel discover-settings-panel">
        <DiscoverSettingsHeader
          desktopAvailable={Boolean(bridge)}
          status={status}
        />
        {!bridge ? (
          <p className="discover-settings-unavailable">
            Recommendation generation is available in the desktop app. No key is
            stored by this browser.
          </p>
        ) : (
          <form
            className="discover-settings-form"
            onSubmit={(event) => {
              event.preventDefault()
              void perform('save')
            }}
          >
            <div className="discover-settings-columns">
              <DiscoverConnectionFields
                provider={provider}
                onProviderChange={(next) => selectProvider(next, status)}
                baseUrl={baseUrl}
                onBaseUrlChange={changeBaseUrl}
                model={model}
                onModelChange={setModel}
                apiKey={apiKey}
                onApiKeyChange={setApiKey}
                disabled={pending || !status}
                status={status}
              />
              <section
                className="discover-settings-sharing"
                aria-label="Data sharing and consent"
              >
                <h3>What you share</h3>
                <p id={disclosureId}>
                  {destination} receives up to 40 rated examples: artists,
                  release and track titles, Overall ratings and standout marks;
                  up to 20 recently shown or dismissed artist/title hints; and
                  the selected release or track for Find similar. No audio,
                  local paths, notes, account details or feedback labels are
                  sent.
                </p>
                <p id={billingId} className="discover-settings-billing">
                  <strong>Paid API usage.</strong> {option.billing}
                </p>
                <div
                  className="discover-settings-consent-box"
                  data-attention={consentAttention && !consented}
                >
                  <label className="discover-settings-consent">
                    <input
                      ref={consentInput}
                      type="checkbox"
                      checked={consented}
                      onChange={(event) => {
                        setConsented(event.target.checked)
                        if (event.target.checked) setConsentAttention(false)
                      }}
                      disabled={pending || !status}
                      aria-describedby={`${noteId} ${disclosureId} ${billingId}`}
                    />
                    <span>
                      I allow Discover to send this metadata to {destination}{' '}
                      when I generate recommendations.
                    </span>
                  </label>
                  <p id={noteId} className="discover-settings-consent-note">
                    {consentNote(consented, saved?.consented === true)}
                  </p>
                </div>
              </section>
            </div>
            <footer className="discover-settings-footer">
              <div className="discover-settings-actions">
                <button
                  className="button button-primary"
                  type="submit"
                  disabled={!canSave}
                >
                  Save settings
                </button>
                <button
                  className="button button-secondary"
                  type="button"
                  disabled={pending || !active || !saved?.configured}
                  onClick={() => void perform('test')}
                >
                  Test connection
                </button>
                <button
                  className="button discover-settings-remove"
                  type="button"
                  disabled={pending || !saved?.configured}
                  onClick={() => void perform('remove')}
                >
                  {provider === 'custom' ? 'Remove endpoint' : 'Remove key'}
                </button>
              </div>
              {status && !active ? (
                <p className="discover-settings-hint">
                  Saving makes {option.label} the provider for Discover and
                  playlist suggestions.
                </p>
              ) : null}
              <details className="discover-settings-details">
                <summary>Request limits and connection checks</summary>
                {status ? (
                  <p>
                    Up to {status.limits.requestsPerHour} requests per hour per
                    app session (shared by connection tests and generation),{' '}
                    {status.limits.maxOutputTokens} output tokens per request,
                    and a {status.limits.timeoutSeconds}-second timeout.
                  </p>
                ) : null}
                <p>
                  Test connection checks model access for the saved provider; it
                  does not generate recommendations. OpenRouter checks use two
                  requests: one for the key and one for the model. Suggestions
                  are checked against Discogs before they appear.
                </p>
              </details>
            </footer>
          </form>
        )}
        {message ? (
          <output className="discover-settings-message" aria-live="polite">
            {message}
          </output>
        ) : null}
      </div>
    </section>
  )
}

function DiscoverSettingsHeader({
  desktopAvailable,
  status,
}: Readonly<{ desktopAvailable: boolean; status: DiscoverStatus | null }>) {
  return (
    <header className="discover-settings-heading">
      <div>
        <h2>AI recommendations</h2>
        <p>
          Optional, metadata-only discovery using your own AI provider account.
        </p>
      </div>
      <div className="discover-settings-badges">
        {status ? (
          <span
            className="discover-settings-badge"
            aria-label={`Provider: ${aiProvider(status.provider).label}`}
          >
            {aiProvider(status.provider).label}
          </span>
        ) : null}
        {desktopAvailable && status ? <ReadinessBadge status={status} /> : null}
      </div>
    </header>
  )
}

function ReadinessBadge({ status }: Readonly<{ status: DiscoverStatus }>) {
  let state = 'off'
  let label = 'Not configured'
  if (status.configured && !status.consented) {
    state = 'attention'
    label = 'Consent required'
  } else if (status.configured) {
    state = 'ready'
    label = 'Connection ready'
  }
  return (
    <span className="discover-settings-badge" data-state={state}>
      {label}
    </span>
  )
}

function consentNote(consented: boolean, savedConsent: boolean) {
  if (consented !== savedConsent)
    return consented
      ? 'Save settings to apply.'
      : 'Save settings to withdraw consent.'
  return consented
    ? 'Allowed.'
    : 'Required. Discover and Test connection stay off until this is allowed and saved.'
}

function sameEndpoint(value: string, saved: string) {
  const trim = (url: string) => url.trim().replace(/\/$/, '')
  return Boolean(saved) && trim(value) === trim(saved)
}
