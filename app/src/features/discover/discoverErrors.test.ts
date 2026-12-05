import { describe, expect, it } from 'vitest'
import { describeDiscoverError, remoteErrorMessage } from './discoverErrors'

const remote = (message: string) =>
  new Error(
    `Error invoking remote method 'discweave:discover:generate': Error: ${message}`,
  )

describe('Discover error messages', () => {
  it('unwraps only module-authored messages from desktop IPC errors', () => {
    expect(remoteErrorMessage(remote('AI provider rejected the API key'))).toBe(
      'AI provider rejected the API key',
    )
    expect(remoteErrorMessage(remote('ENOENT: /Users/private/store.enc'))).toBe(
      '',
    )
    expect(remoteErrorMessage(new Error('AI provider secret body'))).toBe('')
    expect(remoteErrorMessage('not an error')).toBe('')
  })

  it.each([
    [
      'Discover requires a configured AI provider and consent to metadata sharing',
      'consent',
      'Metadata sharing with OpenRouter is not allowed yet.',
    ],
    [
      'Discover requires a configured Discogs connection before generation',
      'discogs',
      'Discogs is not connected.',
    ],
    [
      'Discover reached its six-request hourly session limit',
      'quota',
      'six AI requests per hour',
    ],
    [
      'Discover was cancelled or timed out',
      'timeout',
      'OpenRouter did not answer in time.',
    ],
    [
      'AI provider model spent its output limit on reasoning before answering',
      'provider',
      'spent its whole output budget on reasoning',
    ],
    [
      'AI provider model reached its output limit before finishing the answer',
      'provider',
      'ran out of output tokens',
    ],
    [
      'AI provider rejected the API key',
      'provider',
      'OpenRouter rejected the API key. Check the key and model',
    ],
    [
      'Rate some releases or tracks using Overall before generating recommendations',
      'ratings',
      'before generating recommendations.',
    ],
  ])('explains %s', (message, kind, text) => {
    const described = describeDiscoverError(
      remote(message),
      'OpenRouter',
      'Fallback.',
    )
    expect(described.kind).toBe(kind)
    expect(described.message).toContain(text)
  })

  it('keeps the fallback for errors that did not come from the broker', () => {
    expect(
      describeDiscoverError(new Error('boom'), 'OpenAI', 'Fallback.'),
    ).toEqual({ kind: 'other', message: 'Fallback.' })
  })
})
