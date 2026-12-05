// @vitest-environment node
const {
  createAiChatClient,
  normalizeBaseUrl,
  validModel,
} = require('./ai-chat-client.cjs')

const completion = (value) =>
  Response.json({
    choices: [
      { finish_reason: 'stop', message: { content: JSON.stringify(value) } },
    ],
  })
const prompt = {
  name: 'release_leads',
  instructions: 'Suggest releases',
  input: '{"examples":[]}',
  schema: { type: 'object' },
}

describe('OpenAI-compatible chat client', () => {
  it('routes OpenRouter requests to non-collecting endpoints that honour the schema', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(completion({ leads: [] }))
    const before = vi.fn()
    expect(
      await createAiChatClient({ fetchImpl }).completeJson(
        {
          provider: 'openrouter',
          apiKey: 'sk-or-private',
          model: 'openai/gpt-6-luna',
        },
        prompt,
        new AbortController().signal,
        before,
      ),
    ).toEqual({ leads: [] })
    const [url, options] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(options.redirect).toBe('error')
    expect(options.headers.Authorization).toBe('Bearer sk-or-private')
    const body = JSON.parse(options.body)
    expect(body.provider).toEqual({
      require_parameters: true,
      data_collection: 'deny',
    })
    expect(body.max_tokens).toBe(8000)
    expect(body.reasoning).toEqual({ effort: 'low' })
    expect(body.store).toBeUndefined()
    expect(body.response_format.json_schema).toMatchObject({
      name: 'release_leads',
      strict: true,
    })
    expect(before).toHaveBeenCalledTimes(1)
  })

  it('sends custom endpoint requests without an authorization header when no key is set', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(completion({ leads: [] }))
    await createAiChatClient({ fetchImpl }).completeJson(
      {
        provider: 'custom',
        apiKey: '',
        model: 'llama3.2',
        baseUrl: 'http://localhost:11434/v1',
      },
      prompt,
    )
    const [url, options] = fetchImpl.mock.calls[0]
    expect(url).toBe('http://localhost:11434/v1/chat/completions')
    expect(options.headers.Authorization).toBeUndefined()
    const body = JSON.parse(options.body)
    expect(body.max_tokens).toBe(8000)
    expect(body.provider).toBeUndefined()
  })

  it('refuses to send when a custom endpoint is unsafe', async () => {
    const fetchImpl = vi.fn()
    await expect(
      createAiChatClient({ fetchImpl }).completeJson(
        {
          provider: 'custom',
          apiKey: 'private-key',
          model: 'm',
          baseUrl: 'http://example.com/v1',
        },
        prompt,
      ),
    ).rejects.toThrow('endpoint is not configured')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('tests an OpenRouter key and structured-output support without generation', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: { label: 'k' } }))
      .mockResolvedValueOnce(
        Response.json({
          data: {
            endpoints: [
              { supported_parameters: ['response_format'] },
              { supported_parameters: ['structured_outputs'] },
            ],
          },
        }),
      )
    const before = vi.fn()
    const result = await createAiChatClient({ fetchImpl }).test(
      {
        provider: 'openrouter',
        apiKey: 'sk-or-private',
        model: 'openai/gpt-6-luna:nitro',
      },
      new AbortController().signal,
      before,
    )
    expect(result.ok).toBe(true)
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      'https://openrouter.ai/api/v1/key',
      'https://openrouter.ai/api/v1/models/openai/gpt-6-luna/endpoints',
    ])
    expect(fetchImpl.mock.calls.every(([, o]) => o.method === 'GET')).toBe(true)
    expect(before).toHaveBeenCalledTimes(2)
  })

  it('reports OpenRouter models without structured output support', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: {} }))
      .mockResolvedValueOnce(
        Response.json({
          data: { endpoints: [{ supported_parameters: ['tools'] }] },
        }),
      )
    await expect(
      createAiChatClient({ fetchImpl }).test({
        provider: 'openrouter',
        apiKey: 'sk-or-private',
        model: 'vendor/model',
      }),
    ).rejects.toThrow('does not support structured output')
  })

  it('tests a custom endpoint by listing its models', async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(async () =>
        Response.json({ data: [{ id: 'llama3.2' }] }),
      )
    const credentials = {
      provider: 'custom',
      apiKey: '',
      model: 'llama3.2',
      baseUrl: 'https://llm.example.com/v1',
    }
    const client = createAiChatClient({ fetchImpl })
    expect((await client.test(credentials)).ok).toBe(true)
    expect(fetchImpl.mock.calls[0][0]).toBe('https://llm.example.com/v1/models')
    await expect(
      client.test({ ...credentials, model: 'missing' }),
    ).rejects.toThrow('could not find the model')
  })

  it('rejects truncated output instead of parsing partial JSON', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      Response.json({
        choices: [{ finish_reason: 'length', message: { content: '{"le' } }],
      }),
    )
    await expect(
      createAiChatClient({ fetchImpl }).completeJson(
        { provider: 'openai', apiKey: 'private-key', model: 'gpt-6-luna' },
        prompt,
      ),
    ).rejects.toThrow('reached its output limit')
  })

  it('names reasoning as the cause when thinking used the output limit', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      Response.json({
        choices: [{ finish_reason: 'length', message: { content: '' } }],
        usage: {
          completion_tokens: 8000,
          completion_tokens_details: { reasoning_tokens: 7990 },
        },
      }),
    )
    await expect(
      createAiChatClient({ fetchImpl }).completeJson(
        {
          provider: 'openrouter',
          apiKey: 'private-key',
          model: 'qwen/qwen4-35b-a3b',
        },
        prompt,
      ),
    ).rejects.toThrow('spent its output limit on reasoning')
  })

  it('keeps other unfinished replies generic', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      Response.json({
        choices: [{ finish_reason: 'content_filter', message: {} }],
      }),
    )
    await expect(
      createAiChatClient({ fetchImpl }).completeJson(
        { provider: 'openai', apiKey: 'private-key', model: 'gpt-6-luna' },
        prompt,
      ),
    ).rejects.toThrow('did not complete')
  })
})

describe('Provider settings validation', () => {
  it.each([
    ['https://api.groq.com/openai/v1/', 'https://api.groq.com/openai/v1'],
    ['http://localhost:11434/v1', 'http://localhost:11434/v1'],
    ['http://127.0.0.1:1234/v1', 'http://127.0.0.1:1234/v1'],
    ['http://[::1]:1234/v1', 'http://[::1]:1234/v1'],
  ])('accepts %s', (value, expected) => {
    expect(normalizeBaseUrl(value)).toBe(expected)
  })

  it.each([
    'http://example.com/v1',
    'https://user:pass@example.com/v1',
    'https://example.com/v1?key=secret',
    'https://example.com/v1#fragment',
    'https://example.com/v1?',
    'https://example.com/v1#',
    'file:///etc/passwd',
    'not a url',
    '',
  ])('rejects %s', (value) => {
    expect(normalizeBaseUrl(value)).toBeNull()
  })

  it('requires author/slug model ids for OpenRouter', () => {
    expect(validModel('openrouter', 'anthropic/claude-sonnet-5.5')).toBe(true)
    expect(validModel('openrouter', 'openai/gpt-6-luna:nitro')).toBe(true)
    expect(validModel('openrouter', 'gpt-6-luna')).toBe(false)
    expect(validModel('openai', 'gpt-6-luna')).toBe(true)
    expect(validModel('custom', 'model with spaces')).toBe(false)
  })
})
