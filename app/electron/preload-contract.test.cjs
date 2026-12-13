// @vitest-environment node

const Module = require('node:module')
const path = require('node:path')

const preloadPath = path.join(__dirname, 'preload.cjs')
const originalLoad = Module._load

describe('desktop preload contract', () => {
  afterEach(() => {
    Module._load = originalLoad
    delete require.cache[preloadPath]
  })

  it('exposes only the discweaveDesktop bridge and routes imports and exports over IPC', async () => {
    const exposeInMainWorld = vi.fn()
    const invoke = vi
      .fn()
      .mockResolvedValueOnce({ health: 'ready' })
      .mockResolvedValueOnce({ cancelled: true })
      .mockResolvedValueOnce({ sourceRoot: '/music', files: [] })
      .mockResolvedValueOnce({ cancelled: false, path: '/tmp/export.json' })
      .mockResolvedValueOnce({ path: '/music/track.flac' })
      .mockResolvedValueOnce({ ok: true, changes: [] })
      .mockResolvedValueOnce({ applied: true, files: [] })
      .mockResolvedValueOnce({ ok: true, path: '/music/track.flac' })
      .mockResolvedValueOnce({ ok: true, path: '/music/import.flac' })
      .mockResolvedValueOnce({ mode: 'folder' })
      .mockResolvedValueOnce({ ok: true, mode: 'folder' })

    Module._load = function load(request, parent, isMain) {
      if (request === 'electron') {
        return {
          contextBridge: { exposeInMainWorld },
          ipcRenderer: { invoke },
        }
      }

      return originalLoad.call(this, request, parent, isMain)
    }

    require(preloadPath)

    expect(exposeInMainWorld).toHaveBeenCalledTimes(1)
    const [bridgeName, bridge] = exposeInMainWorld.mock.calls[0]
    expect(bridgeName).toBe('discweaveDesktop')
    expect(Object.keys(bridge).sort()).toEqual([
      'backend',
      'discover',
      'exports',
      'imports',
      'isDesktop',
      'localEdits',
      'localFiles',
      'playlistSuggestions',
      'playlists',
      'updates',
    ])
    expect(Object.keys(bridge.backend)).toEqual(['status'])
    expect(Object.keys(bridge.imports).sort()).toEqual([
      'openFile',
      'pickAndScan',
      'planLooseFileTrash',
      'planReleaseTrash',
      'rescanSource',
      'trashLooseFiles',
      'trashRelease',
      'watch',
    ])
    expect(Object.keys(bridge.imports.watch).sort()).toEqual([
      'add',
      'list',
      'onChanged',
      'remove',
      'scanFiles',
      'snapshot',
      'update',
    ])
    expect(Object.keys(bridge.exports)).toEqual(['download'])
    expect(Object.keys(bridge.playlistSuggestions)).toEqual([
      'status',
      'generate',
      'cancel',
    ])
    expect(Object.keys(bridge.playlists)).toEqual(['inspect', 'export'])
    expect(Object.keys(bridge.localEdits)).toEqual([
      'inspect',
      'preview',
      'apply',
    ])
    expect(Object.keys(bridge.localFiles)).toEqual(['open'])
    expect(Object.keys(bridge.updates)).toEqual(['check', 'dismiss'])

    await expect(bridge.backend.status()).resolves.toEqual({ health: 'ready' })
    await expect(
      bridge.imports.pickAndScan({ mode: 'namesOnly' }),
    ).resolves.toEqual({
      cancelled: true,
    })
    await expect(
      bridge.imports.rescanSource('/music', { mode: 'full' }),
    ).resolves.toEqual({
      sourceRoot: '/music',
      files: [],
    })
    await expect(bridge.exports.download('json')).resolves.toEqual({
      cancelled: false,
      path: '/tmp/export.json',
    })
    await expect(
      bridge.localEdits.inspect({
        localAudioFileId: 'owned-track',
        path: '/music/track.flac',
      }),
    ).resolves.toEqual({
      path: '/music/track.flac',
    })
    await expect(bridge.localEdits.preview({ files: [] })).resolves.toEqual({
      ok: true,
      changes: [],
    })
    await expect(bridge.localEdits.apply({ files: [] })).resolves.toEqual({
      applied: true,
      files: [],
    })
    await expect(
      bridge.localFiles.open({
        digitalTrackFileLinkId: 'owned-track-link',
        localAudioFileId: 'owned-track',
        path: '/music/track.flac',
      }),
    ).resolves.toEqual({
      ok: true,
      path: '/music/track.flac',
    })
    const releaseRequest = {
      sourcePath: '/music/Release',
      filePaths: ['/music/Release/import.flac'],
    }
    await expect(
      bridge.imports.openFile({ path: '/music/import.flac' }),
    ).resolves.toEqual({ ok: true, path: '/music/import.flac' })
    await expect(
      bridge.imports.planReleaseTrash(releaseRequest),
    ).resolves.toEqual({ mode: 'folder' })
    await expect(bridge.imports.trashRelease(releaseRequest)).resolves.toEqual({
      ok: true,
      mode: 'folder',
    })
    await bridge.playlists.inspect({ entries: [] })
    await bridge.playlists.export({
      name: 'Demo',
      entries: [],
      inspectionId: 'plan',
      allowPartial: false,
    })
    expect(invoke).toHaveBeenCalledWith('discweave:playlists:inspect', {
      entries: [],
    })
    expect(invoke).toHaveBeenCalledWith('discweave:playlists:export', {
      name: 'Demo',
      entries: [],
      inspectionId: 'plan',
      allowPartial: false,
    })
    await bridge.updates.check()
    expect(invoke).toHaveBeenCalledWith('discweave:updates:check')
    await bridge.updates.dismiss('1.25.0')
    expect(invoke).toHaveBeenCalledWith('discweave:updates:dismiss', '1.25.0')
    expect(invoke).toHaveBeenNthCalledWith(1, 'discweave:backend:status')
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      'discweave:imports:pick-and-scan',
      { mode: 'namesOnly' },
    )
    expect(invoke).toHaveBeenNthCalledWith(
      3,
      'discweave:imports:rescan-source',
      '/music',
      { mode: 'full' },
    )
    expect(invoke).toHaveBeenNthCalledWith(
      4,
      'discweave:exports:download',
      'json',
    )
    expect(invoke).toHaveBeenNthCalledWith(5, 'discweave:local-edits:inspect', {
      localAudioFileId: 'owned-track',
      path: '/music/track.flac',
    })
    expect(invoke).toHaveBeenNthCalledWith(6, 'discweave:local-edits:preview', {
      files: [],
    })
    expect(invoke).toHaveBeenNthCalledWith(7, 'discweave:local-edits:apply', {
      files: [],
    })
    expect(invoke).toHaveBeenNthCalledWith(8, 'discweave:local-files:open', {
      digitalTrackFileLinkId: 'owned-track-link',
      localAudioFileId: 'owned-track',
      path: '/music/track.flac',
    })
    expect(invoke).toHaveBeenNthCalledWith(9, 'discweave:imports:open-file', {
      path: '/music/import.flac',
    })
    expect(invoke).toHaveBeenNthCalledWith(
      10,
      'discweave:imports:plan-release-trash',
      releaseRequest,
    )
    expect(invoke).toHaveBeenNthCalledWith(
      11,
      'discweave:imports:trash-release',
      releaseRequest,
    )

    expect(Object.keys(bridge.discover)).toEqual([
      'status',
      'save',
      'remove',
      'test',
      'generate',
      'cancel',
      'onProgress',
    ])
    await bridge.discover.remove({ provider: 'openrouter' })
    expect(invoke).toHaveBeenLastCalledWith('discweave:discover:remove', {
      provider: 'openrouter',
    })
    for (const method of ['status', 'test', 'cancel']) {
      await bridge.discover[method]()
      expect(invoke).toHaveBeenLastCalledWith(`discweave:discover:${method}`)
    }
    const discoverSettings = {
      provider: 'openrouter',
      apiKey: 'test-key',
      model: 'openai/gpt-6-luna',
      consented: true,
    }
    await bridge.discover.save(discoverSettings)
    expect(invoke).toHaveBeenLastCalledWith(
      'discweave:discover:save',
      discoverSettings,
    )
    await bridge.discover.generate({ mode: 'familiar' })
    expect(invoke).toHaveBeenLastCalledWith('discweave:discover:generate', {
      mode: 'familiar',
    })

    const looseRequest = {
      groups: [
        { sourcePath: '/music/Loose', filePaths: ['/music/Loose/a.flac'] },
      ],
    }
    await bridge.imports.planLooseFileTrash(looseRequest)
    await bridge.imports.trashLooseFiles({ ...looseRequest, planId: 'loose' })
    expect(invoke).toHaveBeenCalledWith(
      'discweave:imports:plan-loose-file-trash',
      looseRequest,
    )
    expect(invoke).toHaveBeenCalledWith('discweave:imports:trash-loose-files', {
      ...looseRequest,
      planId: 'loose',
    })
  })

  it('forwards Discover progress events and unsubscribes the listener', () => {
    const on = vi.fn()
    const removeListener = vi.fn()
    const exposeInMainWorld = vi.fn()
    Module._load = function load(request, parent, isMain) {
      if (request === 'electron')
        return {
          contextBridge: { exposeInMainWorld },
          ipcRenderer: { invoke: vi.fn(), on, removeListener },
        }
      return originalLoad.call(this, request, parent, isMain)
    }
    require(preloadPath)
    const bridge = exposeInMainWorld.mock.calls[0][1]
    const listener = vi.fn()
    const unsubscribe = bridge.discover.onProgress(listener)
    expect(on).toHaveBeenCalledWith(
      'discweave:discover:progress',
      expect.any(Function),
    )
    const handler = on.mock.calls[0][1]
    handler({ sender: 'ignored' }, { stage: 'model', examples: 12 })
    expect(listener).toHaveBeenCalledWith({ stage: 'model', examples: 12 })
    unsubscribe()
    expect(removeListener).toHaveBeenCalledWith(
      'discweave:discover:progress',
      handler,
    )
  })
})
