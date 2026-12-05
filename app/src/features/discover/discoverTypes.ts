export type DiscoverMode = 'familiar' | 'adventurous'
export type DiscoverFeedback = 'notInterested' | 'alreadyKnow'

export type DiscoverRelease = {
  externalId: string
  title: string
  artists: string[]
  year: number | null
  labels: string[]
  genres: string[]
  formats: string[]
  sourceUrl: string
  attribution: string
  reason: string
  appleMusicSearchUrl: string
}

export type DiscoverResult = {
  items: DiscoverRelease[]
  message: string
}

export type AiProvider = 'openai' | 'openrouter' | 'custom'

export type AiProviderStatus = {
  configured: boolean
  hasKey?: boolean
  model: string
  consented: boolean
  baseUrl?: string
}

export type DiscoverStatus = AiProviderStatus & {
  provider: AiProvider
  providers: Record<AiProvider, AiProviderStatus>
  storage: 'secure' | 'session' | 'unavailable'
  limits: {
    requestsPerHour: number
    maxOutputTokens: number
    timeoutSeconds: number
  }
}

export type DiscoverRequest = {
  mode: DiscoverMode
  releaseId?: string
  trackId?: string
}

export type DiscoverStage = 'catalog' | 'profile' | 'model' | 'verify'

export type DiscoverProgressEvent = {
  stage: DiscoverStage
  examples?: number
  leads?: number
}

export type DiscoverBridge = {
  status: () => Promise<DiscoverStatus>
  save: (request: {
    provider: AiProvider
    apiKey: string
    model: string
    consented: boolean
    baseUrl?: string
  }) => Promise<DiscoverStatus>
  remove: (request: { provider: AiProvider }) => Promise<DiscoverStatus>
  test: () => Promise<{ ok: boolean; message: string }>
  generate: (request: DiscoverRequest) => Promise<DiscoverResult>
  cancel: () => Promise<void>
  // Older desktop builds do not report progress; the UI then stays on the
  // first stage with an elapsed timer.
  onProgress?: (listener: (event: DiscoverProgressEvent) => void) => () => void
}
