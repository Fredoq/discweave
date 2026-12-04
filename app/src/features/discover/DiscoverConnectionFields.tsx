import { useId } from 'react'
import { aiProvider, aiProviders, type AiProviderOption } from './aiProviders'
import type { AiProvider, DiscoverStatus } from './discoverTypes'

type Props = {
  provider: AiProvider
  onProviderChange: (provider: AiProvider) => void
  baseUrl: string
  onBaseUrlChange: (value: string) => void
  model: string
  onModelChange: (value: string) => void
  apiKey: string
  onApiKeyChange: (value: string) => void
  disabled: boolean
  status: DiscoverStatus | null
}

export function DiscoverConnectionFields({
  provider,
  onProviderChange,
  baseUrl,
  onBaseUrlChange,
  model,
  onModelChange,
  apiKey,
  onApiKeyChange,
  disabled,
  status,
}: Readonly<Props>) {
  const modelHintId = useId()
  const option = aiProvider(provider)
  return (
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
            onProviderChange(event.target.value as AiProvider)
          }
          disabled={disabled}
        >
          {aiProviders.map((item) => (
            <option key={item.id} value={item.id}>
              {item.id === 'custom' ? 'Custom (OpenAI-compatible)' : item.label}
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
            onChange={(event) => onBaseUrlChange(event.target.value)}
            placeholder="https://api.example.com/v1"
            disabled={disabled}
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
          onChange={(event) => onModelChange(event.target.value)}
          disabled={disabled}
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
          onChange={(event) => onApiKeyChange(event.target.value)}
          placeholder={keyPlaceholder(
            option,
            savedKeyReusable(provider, baseUrl, status),
          )}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <p className="discover-settings-storage" data-storage={status?.storage}>
        {status ? storageLabel(status) : 'Loading recommendation settings…'}
      </p>
    </section>
  )
}

function keyPlaceholder(option: AiProviderOption, reusable: boolean) {
  if (reusable) return 'Leave blank to keep the saved key'
  if (option.keyRequired) return `Enter your ${option.label} API key`
  return 'Optional for local servers; a saved key is not reused for a new URL'
}

// The vault reuses a saved key only for the same destination.
function savedKeyReusable(
  provider: AiProvider,
  baseUrl: string,
  status: DiscoverStatus | null,
) {
  const saved = status?.providers[provider]
  if (!saved?.configured || saved.hasKey === false) return false
  if (provider !== 'custom') return true
  const trim = (url: string) => url.trim().replace(/\/$/, '')
  return trim(baseUrl) === trim(saved.baseUrl ?? '')
}

function storageLabel(status: DiscoverStatus) {
  if (status.storage === 'secure')
    return 'Protected by operating-system secure storage'
  if (status.storage === 'session')
    return 'Session only — secure storage is unavailable; the key is lost when the app closes'
  return 'Secure storage is unavailable; a new key will be kept for this session only'
}
