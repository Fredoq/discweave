// @vitest-environment node
const {
  createUpdateCheck,
  latestReleaseUrl,
  registerUpdateCheckIpc,
} = require('./update-check.cjs')

function releaseResponse(release, init) {
  return Response.json(
    {
      draft: false,
      prerelease: false,
      html_url: `https://github.com/Fredoq/discweave/releases/tag/${release.tag_name}`,
      ...release,
    },
    init,
  )
}

function updateCheck(fetchImpl, overrides = {}) {
  return createUpdateCheck({
    currentVersion: '1.24.10',
    isPackaged: true,
    fetchImpl,
    ...overrides,
  })
}

describe('desktop update check', () => {
  it('reports a newer published release with its GitHub release page', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(releaseResponse({ tag_name: 'v1.25.0' }))

    await expect(updateCheck(fetchImpl).check()).resolves.toEqual({
      status: 'update-available',
      currentVersion: '1.24.10',
      latestVersion: '1.25.0',
      releaseUrl: 'https://github.com/Fredoq/discweave/releases/tag/v1.25.0',
    })
    expect(fetchImpl).toHaveBeenCalledWith(
      latestReleaseUrl,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
  })

  it('compares versions numerically rather than as text', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(releaseResponse({ tag_name: 'v1.24.9' }))

    await expect(updateCheck(fetchImpl).check()).resolves.toEqual({
      status: 'up-to-date',
      currentVersion: '1.24.10',
    })
  })

  it('reports up to date when the latest release is the running version', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(releaseResponse({ tag_name: 'v1.24.10' }))

    await expect(updateCheck(fetchImpl).check()).resolves.toMatchObject({
      status: 'up-to-date',
    })
  })

  it('checks GitHub only once per app launch', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(releaseResponse({ tag_name: 'v1.25.0' }))
    const check = updateCheck(fetchImpl)

    await check.check()
    await check.check()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('skips the network in unpackaged development builds', async () => {
    const fetchImpl = vi.fn()

    await expect(
      updateCheck(fetchImpl, { isPackaged: false }).check(),
    ).resolves.toEqual({ status: 'unavailable' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it.each([
    ['a network failure', () => Promise.reject(new Error('offline'))],
    [
      'an error status',
      () => Promise.resolve(new Response('rate limited', { status: 403 })),
    ],
    [
      'a malformed tag',
      () => Promise.resolve(releaseResponse({ tag_name: 'nightly' })),
    ],
    [
      'a prerelease',
      () =>
        Promise.resolve(
          releaseResponse({ tag_name: 'v1.25.0', prerelease: true }),
        ),
    ],
    [
      'a release page outside the DiscWeave repository',
      () =>
        Promise.resolve(
          releaseResponse({
            tag_name: 'v1.25.0',
            html_url: 'https://example.com/releases/v1.25.0',
          }),
        ),
    ],
  ])('reports unavailable for %s', async (_name, response) => {
    await expect(
      updateCheck(vi.fn().mockImplementation(response)).check(),
    ).resolves.toEqual({ status: 'unavailable' })
  })

  it('answers only windows owned by the app', async () => {
    const handlers = new Map()
    const ownedSender = {}
    registerUpdateCheckIpc({
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
      updateCheck: { check: async () => ({ status: 'unavailable' }) },
      isOwnedSender: (sender) => sender === ownedSender,
    })
    const handler = handlers.get('discweave:updates:check')

    await expect(handler({ sender: ownedSender })).resolves.toEqual({
      status: 'unavailable',
    })
    await expect(handler({ sender: {} })).rejects.toThrow(
      'Update checks are available only in the application window',
    )
  })
})
