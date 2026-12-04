import { useEffect, useId, useRef, useState } from 'react'
import type { SettingsMode } from '../settings/settingsModel'
import { ViewModeSwitch } from '../settings/settingsShared'
import { aiProvider, aiProviderDestination, aiProviders } from './aiProviders'
import { discoverBridge } from './discoverApi'
import type { AiProvider, DiscoverStatus } from './discoverTypes'
import './discover-settings.css'

export function DiscoverSettings({
  onModeChange,
}: Readonly<{ onModeChange?: (mode: SettingsMode) => void }>) {
  const bridge = discoverBridge()
  const disclosureId = useId()
  const billingId = useId()
  const modelHintId = useId()
  const [status, setStatus] = useState<DiscoverStatus | null>(null)
  const [provider, setProvider] = useState<AiProvider>('openai')
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [consented, setConsented] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const mounted = useRef(false)
  const busy = useRef(false)

  useEffect(() => {
    mounted.current = true
    let current = true
    void bridge
      ?.status()
      .then((next) => {
        if (!current) return
        setStatus(next)
        selectProvider(next.provider, next)
      })
      .catch(() => {
        if (current) setMessage('Recommendation settings could not be loaded.')
      })
    return () => {
      current = false
      mounted.current = false
    }
  }, [bridge])

  // Each provider keeps its own saved model, endpoint and consent.
  function selectProvider(next: AiProvider, from: DiscoverStatus | null) {
    const saved = from?.providers[next]
    setProvider(next)
    setApiKey('')
    setModel(saved?.model ?? '')
    setBaseUrl(saved?.baseUrl ?? '')
    setConsented(saved?.consented ?? false)
  }

  async function perform(action: 'save' | 'remove' | 'test') {
    if (!bridge || busy.current) return
    busy.current = true
    setPending(true)
    setMessage('')
    const key = apiKey
    setApiKey('')
    try {
      if (action === 'test') {
        const result = await bridge.test()
        if (mounted.current) setMessage(result.message)
      } else {
        const next =
          action === 'save'
            ? await bridge.save({
                provider,
                apiKey: key,
                model: model.trim(),
                consented,
                ...(provider === 'custom' ? { baseUrl: baseUrl.trim() } : {}),
              })
            : await bridge.remove({ provider })
        if (!mounted.current) return
        setStatus(next)
        selectProvider(action === 'save' ? provider : next.provider, next)
        setMessage(
          action === 'remove'
            ? `${option.label} connection removed.`
            : 'Recommendation settings saved.',
        )
      }
    } catch {
      if (mounted.current)
        setMessage(
          'The operation could not be completed. Check your settings and try again.',
        )
    } finally {
      busy.current = false
      if (mounted.current) setPending(false)
    }
  }

  const option = aiProvider(provider)
  const saved = status?.providers[provider]
  const active = status?.provider === provider
  const destination = aiProviderDestination(provider, baseUrl)
  const keyPlaceholder = saved?.configured
    ? 'Leave blank to keep the saved key'
    : option.keyRequired
      ? `Enter your ${option.label} API key`
      : 'Optional for local servers'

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
              <section
                className="discover-settings-connection"
                aria-label="Provider connection"
              >
                <h3>Connection</h3>
                <label className="settings-control">
                  <span>Provider</span>
                  <select
                    value={provider}
                    onChange={(event) =>
                      selectProvider(event.target.value as AiProvider, status)
                    }
                    disabled={pending || !status}
                  >
                    {aiProviders.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.id === 'custom'
                          ? 'Custom (OpenAI-compatible)'
                          : item.label}
                      </option>
                    ))}
                  </select>
                </label>
                {provider === 'custom' ? (
                  <label className="settings-control">
                    <span>Endpoint URL</span>
                    <input
                      type="url"
                      value={baseUrl}
                      onChange={(event) => setBaseUrl(event.target.value)}
                      placeholder="https://api.example.com/v1"
                      disabled={pending || !status}
                      autoComplete="off"
                      spellCheck={false}
                      required
                    />
                  </label>
                ) : null}
                <label className="settings-control">
                  <span>Model</span>
                  <input
                    type="text"
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                    disabled={pending || !status}
                    aria-describedby={modelHintId}
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                </label>
                <p id={modelHintId} className="discover-settings-hint">
                  {option.modelHint}
                </p>
                <label className="settings-control">
                  <span>API key</span>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    placeholder={keyPlaceholder}
                    disabled={pending || !status}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
                <p
                  className="discover-settings-storage"
                  data-storage={status?.storage}
                >
                  {status
                    ? storageLabel(status)
                    : 'Loading recommendation settings…'}
                </p>
              </section>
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
                <label className="discover-settings-consent">
                  <input
                    type="checkbox"
                    checked={consented}
                    onChange={(event) => setConsented(event.target.checked)}
                    disabled={pending || !status}
                    aria-describedby={`${disclosureId} ${billingId}`}
                  />
                  <span>
                    I allow Discover to send this metadata to {destination} when
                    I generate recommendations.
                  </span>
                </label>
              </section>
            </div>
            <footer className="discover-settings-footer">
              <div className="discover-settings-actions">
                <button
                  className="button button-primary"
                  type="submit"
                  disabled={
                    pending ||
                    !status ||
                    !model.trim() ||
                    (provider === 'custom' && !baseUrl.trim()) ||
                    (option.keyRequired && !apiKey.trim() && !saved?.configured)
                  }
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
        {desktopAvailable && status ? (
          <span
            className="discover-settings-badge"
            data-configured={status.configured}
          >
            {status.configured ? 'Key configured' : 'No key configured'}
          </span>
        ) : null}
      </div>
    </header>
  )
}

function storageLabel(status: DiscoverStatus) {
  if (status.storage === 'secure')
    return 'Protected by operating-system secure storage'
  if (status.storage === 'session')
    return 'Session only — secure storage is unavailable; the key is lost when the app closes'
  return 'Secure storage is unavailable; a new key will be kept for this session only'
}
