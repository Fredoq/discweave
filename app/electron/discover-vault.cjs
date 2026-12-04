const fs = require('node:fs/promises')
const path = require('node:path')
const {
  PROVIDERS,
  PROVIDER_IDS,
  DEFAULT_PROVIDER,
  isProvider,
  normalizeBaseUrl,
  validModel,
} = require('./ai-chat-client.cjs')

const DEFAULT_MODEL = PROVIDERS[DEFAULT_PROVIDER].defaultModel

// Stored shape: { version: 2, provider, profiles: { [provider]: profile } }
// where a profile is { apiKey, model, consented, baseUrl? }. Each provider
// keeps its own key and its own consent, so switching providers never sends
// metadata or a key to a destination the collector did not approve.
function createDiscoverVault({ safeStorage, storePath, fileSystem = fs }) {
  let settings = null
  let loaded = false
  let storage = null
  let queue = Promise.resolve()

  function secureAvailable() {
    return (
      safeStorage.isEncryptionAvailable() &&
      safeStorage.getSelectedStorageBackend?.() !== 'basic_text'
    )
  }

  async function load() {
    if (loaded) return
    loaded = true
    if (!secureAvailable()) return
    try {
      const stat = await fileSystem.stat(storePath)
      if (stat.size > 32768) return
      const encrypted = await fileSystem.readFile(storePath)
      const value = JSON.parse(safeStorage.decryptString(encrypted))
      settings = validateStore(value)
      storage = settings ? 'secure' : null
    } catch {
      // Missing, locked, or unreadable OS storage is never a plaintext fallback.
      settings = null
    }
  }

  function serialize(action) {
    const result = queue.then(action)
    queue = result.catch(() => {})
    return result
  }

  async function persist(next) {
    if (secureAvailable()) {
      const encrypted = safeStorage.encryptString(JSON.stringify(next))
      await fileSystem.mkdir(path.dirname(storePath), {
        recursive: true,
        mode: 0o700,
      })
      const temporary = `${storePath}.tmp`
      try {
        await fileSystem.writeFile(temporary, encrypted, { mode: 0o600 })
        await fileSystem.rename(temporary, storePath)
      } catch {
        await fileSystem.rm(temporary, { force: true }).catch(() => {})
        throw new Error('Could not save the key in secure storage')
      }
    } else {
      // Remove any older encrypted credential so session changes cannot revive it.
      await fileSystem.rm(storePath, { force: true })
    }
    storage = secureAvailable() ? 'secure' : 'session'
    settings = next
  }

  function statusValue() {
    const emptyStorage = secureAvailable() ? 'secure' : 'unavailable'
    const provider = settings?.provider ?? DEFAULT_PROVIDER
    const providers = Object.fromEntries(
      PROVIDER_IDS.map((id) => [id, profileStatus(id, settings?.profiles[id])]),
    )
    return {
      provider,
      ...providers[provider],
      providers,
      storage: settings ? storage : emptyStorage,
    }
  }

  return {
    status: () =>
      serialize(async () => {
        await load()
        return statusValue()
      }),
    // Credentials of the active provider, or null when it is not configured.
    credentials: () =>
      serialize(async () => {
        await load()
        const provider = settings?.provider
        const profile = provider ? settings.profiles[provider] : null
        if (!profile || !configured(provider, profile)) return null
        return {
          provider,
          apiKey: profile.apiKey,
          model: profile.model,
          consented: profile.consented,
          ...(provider === 'custom' ? { baseUrl: profile.baseUrl } : {}),
        }
      }),
    save: (request) =>
      serialize(async () => {
        await load()
        const provider = request?.provider ?? DEFAULT_PROVIDER
        if (!isProvider(provider))
          throw new Error('Choose a supported AI provider')
        const previous = settings?.profiles[provider]
        const baseUrl =
          provider === 'custom' ? normalizeBaseUrl(request?.baseUrl) : null
        // A saved key is reused only for the same destination; a changed
        // custom endpoint never silently receives the previous key.
        const sameDestination =
          provider !== 'custom' || previous?.baseUrl === baseUrl
        const profile = validateProfile(provider, {
          apiKey:
            request?.apiKey || (sameDestination ? previous?.apiKey : '') || '',
          model: request?.model,
          consented: request?.consented,
          baseUrl,
        })
        if (!profile || !configured(provider, profile))
          throw new Error(invalidMessage(provider))
        await persist({
          version: 2,
          provider,
          profiles: { ...settings?.profiles, [provider]: profile },
        })
        return statusValue()
      }),
    remove: (request) =>
      serialize(async () => {
        await load()
        const provider = request?.provider ?? settings?.provider
        const profiles = { ...settings?.profiles }
        if (isProvider(provider)) delete profiles[provider]
        if (!Object.keys(profiles).length) {
          await fileSystem.rm(storePath, { force: true })
          settings = null
          storage = null
          return statusValue()
        }
        await persist({
          version: 2,
          provider:
            settings.provider === provider
              ? Object.keys(profiles)[0]
              : settings.provider,
          profiles,
        })
        return statusValue()
      }),
  }
}

function profileStatus(provider, profile) {
  return {
    configured: Boolean(profile && configured(provider, profile)),
    hasKey: Boolean(profile?.apiKey),
    model: profile?.model ?? PROVIDERS[provider].defaultModel,
    consented: profile?.consented === true,
    ...(provider === 'custom' ? { baseUrl: profile?.baseUrl ?? '' } : {}),
  }
}

function configured(provider, profile) {
  return PROVIDERS[provider].keyRequired
    ? Boolean(profile.apiKey)
    : Boolean(profile.baseUrl)
}

function invalidMessage(provider) {
  if (provider === 'custom')
    return 'Enter a valid HTTPS endpoint (HTTP only for localhost), a model id and an optional API key'
  return `Enter a valid ${PROVIDERS[provider].label} API key and model id`
}

function validKey(value, required) {
  if (value === '' && !required) return true
  return (
    typeof value === 'string' &&
    value.length >= 8 &&
    value.length <= 512 &&
    !/\s/.test(value)
  )
}

function validateProfile(provider, value) {
  if (
    !validKey(value?.apiKey, PROVIDERS[provider].keyRequired) ||
    !validModel(provider, value?.model) ||
    typeof value?.consented !== 'boolean'
  )
    return null
  if (provider === 'custom' && !normalizeBaseUrl(value.baseUrl)) return null
  return {
    apiKey: value.apiKey,
    model: value.model,
    consented: value.consented,
    ...(provider === 'custom'
      ? { baseUrl: normalizeBaseUrl(value.baseUrl) }
      : {}),
  }
}

function validateStore(value) {
  // Version 1 stored a single OpenAI profile at the top level.
  if (value?.version === undefined && typeof value?.apiKey === 'string') {
    const profile = validateProfile('openai', value)
    return profile
      ? { version: 2, provider: 'openai', profiles: { openai: profile } }
      : null
  }
  if (value?.version !== 2 || !isProvider(value.provider)) return null
  const profiles = {}
  for (const id of PROVIDER_IDS) {
    if (value.profiles?.[id] === undefined) continue
    const profile = validateProfile(id, value.profiles[id])
    if (!profile) return null
    profiles[id] = profile
  }
  return profiles[value.provider]
    ? { version: 2, provider: value.provider, profiles }
    : null
}

module.exports = { createDiscoverVault, DEFAULT_MODEL }
