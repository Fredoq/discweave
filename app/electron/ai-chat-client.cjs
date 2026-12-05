const { readBoundedJson } = require('./discover-json.cjs')

// Every supported provider speaks the OpenAI-compatible Chat Completions
// protocol. Presets only fix the endpoint and a sensible default model.
const PROVIDERS = Object.freeze({
  openai: Object.freeze({
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6-luna',
    keyRequired: true,
  }),
  openrouter: Object.freeze({
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-6-luna',
    keyRequired: true,
  }),
  custom: Object.freeze({
    label: 'Custom',
    baseUrl: null,
    defaultModel: '',
    keyRequired: false,
  }),
})
const PROVIDER_IDS = Object.freeze(Object.keys(PROVIDERS))
const DEFAULT_PROVIDER = 'openai'
// Reasoning ("thinking") models spend part of this budget before they write
// the answer, so it leaves room for a full 20-lead JSON reply after thinking.
// Providers bill actual usage, not the cap.
const MAX_OUTPUT_TOKENS = 8000
const MAX_RESPONSE_BYTES = 65536
const MAX_MODEL_LIST_BYTES = 1048576
const LOW_EFFORT_MODELS = new Set(['gpt-6-luna', 'openai/gpt-6-luna'])
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function isProvider(value) {
  return typeof value === 'string' && Object.hasOwn(PROVIDERS, value)
}

function validModel(provider, value) {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 200 ||
    !/^[\w.:/@+-]+$/.test(value)
  )
    return false
  // OpenRouter model ids are author/slug with an optional :variant suffix.
  return provider !== 'openrouter' || /^[\w.-]+\/[\w.:+-]+$/.test(value)
}

// Custom endpoints must be HTTPS, except plain HTTP on loopback for local
// servers such as Ollama or LM Studio. Credentials, queries and fragments
// are rejected so a URL cannot smuggle secrets or alter request routing.
function normalizeBaseUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 300)
    return null
  let url
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  const secure =
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
  // An empty "?" or "#" leaves url.search/hash blank but stays in href.
  if (
    !secure ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.href.includes('?') ||
    url.href.includes('#')
  )
    return null
  let href = url.href
  while (href.endsWith('/')) href = href.slice(0, -1)
  return href
}

function baseUrlFor(credentials) {
  return credentials.provider === 'custom'
    ? normalizeBaseUrl(credentials.baseUrl)
    : PROVIDERS[credentials.provider]?.baseUrl
}

function providerError(status) {
  if (status === 401 || status === 403)
    return 'AI provider rejected the API key'
  if (status === 404) return 'AI provider could not find the model or endpoint'
  if (status === 429) return 'AI provider rate or account limit reached'
  return 'AI provider request failed'
}

function providerOptions(credentials) {
  const lowEffort = LOW_EFFORT_MODELS.has(credentials.model)
  if (credentials.provider === 'openai')
    return {
      store: false,
      max_completion_tokens: MAX_OUTPUT_TOKENS,
      ...(lowEffort ? { reasoning_effort: 'low' } : {}),
    }
  if (credentials.provider === 'openrouter')
    return {
      max_tokens: MAX_OUTPUT_TOKENS,
      // Route only to endpoints that honour the JSON schema and do not
      // collect prompts for training or other non-transient use.
      provider: { require_parameters: true, data_collection: 'deny' },
      ...(lowEffort ? { reasoning: { effort: 'low' } } : {}),
    }
  return { max_tokens: MAX_OUTPUT_TOKENS }
}

function reasoningTokens(result) {
  const value = result?.usage?.completion_tokens_details?.reasoning_tokens
  return Number.isInteger(value) ? value : 0
}

function createAiChatClient({ fetchImpl = fetch } = {}) {
  async function send(credentials, path, signal, beforeRequest, options) {
    const baseUrl = baseUrlFor(credentials ?? {})
    if (!baseUrl) throw new Error('AI provider endpoint is not configured')
    const { body, maxBytes = MAX_RESPONSE_BYTES } = options ?? {}
    signal?.throwIfAborted()
    // Charge the broker quota only once a validated HTTP attempt is about to start.
    beforeRequest?.()
    const response = await fetchImpl(`${baseUrl}/${path}`, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal,
      headers: {
        ...(credentials.apiKey
          ? { Authorization: `Bearer ${credentials.apiKey}` }
          : {}),
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    if (!response.ok) throw new Error(providerError(response.status))
    return await readBoundedJson(
      response,
      maxBytes,
      'AI provider response exceeded the size limit',
    )
  }

  return {
    // Returns the parsed JSON object produced under a strict JSON schema.
    completeJson: async (
      credentials,
      { name, instructions, input, schema },
      signal,
      beforeRequest,
    ) => {
      const result = await send(
        credentials,
        'chat/completions',
        signal,
        beforeRequest,
        {
          body: {
            model: credentials.model,
            messages: [
              { role: 'system', content: instructions },
              { role: 'user', content: input },
            ],
            response_format: {
              type: 'json_schema',
              json_schema: { name, strict: true, schema },
            },
            ...providerOptions(credentials),
          },
        },
      )
      const choice = Array.isArray(result?.choices) ? result.choices[0] : null
      if (choice?.finish_reason === 'length')
        throw Object.assign(
          new Error(
            reasoningTokens(result) > 0
              ? 'AI provider model spent its output limit on reasoning before answering'
              : 'AI provider model reached its output limit before finishing the answer',
          ),
          { code: 'ai_output_limit' },
        )
      if (choice?.finish_reason !== 'stop')
        throw new Error('AI provider did not complete the request')
      const content = choice.message?.content
      if (choice.message?.refusal || typeof content !== 'string')
        throw new Error('AI provider returned an invalid response')
      try {
        return JSON.parse(content)
      } catch {
        throw new Error('AI provider returned an invalid response')
      }
    },
    // Checks credentials and model availability without a paid generation.
    test: async (credentials, signal, beforeRequest) => {
      const { provider, model } = credentials
      if (provider === 'openrouter') {
        await send(credentials, 'key', signal, beforeRequest)
        const result = await send(
          credentials,
          `models/${model.split(':')[0]}/endpoints`,
          signal,
          beforeRequest,
          { maxBytes: MAX_MODEL_LIST_BYTES },
        )
        const endpoints = result?.data?.endpoints
        if (!Array.isArray(endpoints) || !endpoints.length)
          throw new Error('AI provider could not find the model or endpoint')
        if (
          !endpoints.some(
            (endpoint) =>
              Array.isArray(endpoint?.supported_parameters) &&
              endpoint.supported_parameters.includes('structured_outputs'),
          )
        )
          throw new Error(
            'AI provider model does not support structured output',
          )
      } else if (provider === 'openai') {
        await send(
          credentials,
          `models/${encodeURIComponent(model)}`,
          signal,
          beforeRequest,
        )
      } else {
        const result = await send(
          credentials,
          'models',
          signal,
          beforeRequest,
          {
            maxBytes: MAX_MODEL_LIST_BYTES,
          },
        )
        const models = Array.isArray(result?.data) ? result.data : []
        if (!models.some((item) => item?.id === model))
          throw new Error('AI provider could not find the model or endpoint')
      }
      return {
        ok: true,
        message:
          'Connection accepted and model available. Generation has not been tested.',
      }
    },
  }
}

module.exports = {
  createAiChatClient,
  normalizeBaseUrl,
  validModel,
  isProvider,
  PROVIDERS,
  PROVIDER_IDS,
  DEFAULT_PROVIDER,
  MAX_OUTPUT_TOKENS,
}
