import type { AiProvider } from './discoverTypes'

export type AiProviderOption = {
  id: AiProvider
  label: string
  keyRequired: boolean
  modelHint: string
  billing: string
}

// Every option uses the OpenAI-compatible Chat Completions protocol; the
// Electron broker owns the endpoint for presets and validates custom URLs.
export const aiProviders: readonly AiProviderOption[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    keyRequired: true,
    modelHint: 'An OpenAI model id, for example gpt-6-luna.',
    billing:
      'OpenAI bills actual usage; cancelled generations may still be billed. Response storage is disabled, but provider abuse-monitoring retention may still apply.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    keyRequired: true,
    modelHint:
      'An OpenRouter model id such as openai/gpt-6-luna. The model must support structured outputs.',
    billing:
      'OpenRouter bills actual usage; cancelled generations may still be billed. Requests are routed only to endpoints that do not collect prompts, but provider retention for abuse monitoring may still apply.',
  },
  {
    id: 'custom',
    label: 'Custom',
    keyRequired: false,
    modelHint:
      'An OpenAI-compatible Chat Completions endpoint whose model supports strict JSON schema output, such as Groq, Ollama or LM Studio. Use HTTPS; plain HTTP is allowed only for localhost.',
    billing:
      'The endpoint operator decides billing and retention. Check its data controls before allowing metadata sharing.',
  },
]

export function aiProvider(id: AiProvider) {
  return aiProviders.find((option) => option.id === id) ?? aiProviders[0]
}

// The display name used in consent copy: a custom endpoint is named by host.
export function aiProviderDestination(id: AiProvider, baseUrl = '') {
  if (id !== 'custom') return aiProvider(id).label
  try {
    return new URL(baseUrl).host || 'the custom endpoint'
  } catch {
    return 'the custom endpoint'
  }
}
