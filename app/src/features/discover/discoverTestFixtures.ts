import { vi } from 'vitest'
import type {
  DiscoverBridge,
  DiscoverRelease,
  DiscoverStatus,
} from './discoverTypes'

export function testDiscoverStatus(
  patch: Partial<DiscoverStatus> = {},
): DiscoverStatus {
  const status: DiscoverStatus = {
    provider: 'openai',
    configured: true,
    model: 'gpt-6-luna',
    consented: true,
    providers: {
      openai: { configured: true, model: 'gpt-6-luna', consented: true },
      openrouter: {
        configured: false,
        model: 'openai/gpt-6-luna',
        consented: false,
      },
      custom: { configured: false, model: '', consented: false, baseUrl: '' },
    },
    storage: 'secure',
    limits: { requestsPerHour: 6, maxOutputTokens: 8000, timeoutSeconds: 180 },
    ...patch,
  }
  // Keep the active provider entry consistent with top-level overrides.
  if (!patch.providers) {
    const { configured, model, consented, baseUrl } = status
    status.providers = {
      ...status.providers,
      [status.provider]: {
        ...status.providers[status.provider],
        configured,
        model,
        consented,
        ...(baseUrl === undefined ? {} : { baseUrl }),
      },
    }
  }
  return status
}

export function testDiscoverRelease(externalId = '123'): DiscoverRelease {
  return {
    externalId,
    title: `Verified release ${externalId}`,
    artists: ['Test Artist'],
    year: 2001,
    labels: ['Test Label'],
    genres: ['Electronic'],
    formats: ['Vinyl'],
    sourceUrl: `https://www.discogs.com/release/${externalId}`,
    attribution: 'Data provided by Discogs.',
    reason: 'Shares an artist with a positively rated release.',
    appleMusicSearchUrl: 'https://music.apple.com/search?term=test',
  }
}

export function installDiscoverBridge(patch: Partial<DiscoverBridge> = {}) {
  const bridge: DiscoverBridge = {
    status: vi.fn().mockResolvedValue(testDiscoverStatus()),
    save: vi.fn().mockResolvedValue(testDiscoverStatus()),
    remove: vi
      .fn()
      .mockResolvedValue(
        testDiscoverStatus({ configured: false, consented: false }),
      ),
    test: vi
      .fn()
      .mockResolvedValue({ ok: true, message: 'Connection verified.' }),
    generate: vi.fn().mockResolvedValue({
      items: [testDiscoverRelease()],
      message: '1 eligible release found.',
    }),
    cancel: vi.fn().mockResolvedValue(undefined),
    ...patch,
  }
  Object.defineProperty(window, 'discweaveDesktop', {
    configurable: true,
    value: { isDesktop: true, discover: bridge },
  })
  return bridge
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
