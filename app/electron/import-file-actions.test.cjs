// @vitest-environment node

const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createImportFileActions } = require('./import-file-actions.cjs')

describe('import file actions', () => {
  let root
  let home

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'discweave-import-files-'))
    home = path.join(root, 'home')
    await fs.mkdir(home)
  })

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  async function writeFile(relativePath) {
    const filePath = path.join(root, relativePath)
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, 'audio')
    return filePath
  }

  function actionsWith({
    trusted = () => true,
    protectedFolders = [],
    openPath = vi.fn().mockResolvedValue(''),
    trashItem = vi.fn().mockResolvedValue(undefined),
    fileSystem = fs,
  } = {}) {
    return {
      openPath,
      trashItem,
      actions: createImportFileActions({
        fs: fileSystem,
        shell: { openPath, trashItem },
        isTrustedFilePath: async (filePath) => trusted(filePath),
        protectedFolders: async () => protectedFolders,
        homeDirectory: home,
      }),
    }
  }

  it('opens a scanned file in the default player', async () => {
    const filePath = await writeFile('Library/Release/01.flac')
    const { actions, openPath } = actionsWith()

    await expect(actions.openFile({ path: filePath })).resolves.toEqual({
      ok: true,
      path: filePath,
    })
    expect(openPath).toHaveBeenCalledWith(filePath)
  })

  it('refuses to open files that no import scan captured', async () => {
    const filePath = await writeFile('Library/Release/01.flac')
    const { actions, openPath } = actionsWith({ trusted: () => false })

    await expect(actions.openFile({ path: filePath })).resolves.toMatchObject({
      ok: false,
      reason: 'invalid-path',
    })
    await expect(
      actions.openFile({ path: 'relative/01.flac' }),
    ).resolves.toMatchObject({ ok: false, reason: 'invalid-path' })
    expect(openPath).not.toHaveBeenCalled()
  })

  it('reports a missing file without opening it', async () => {
    const { actions, openPath } = actionsWith()
    const filePath = path.join(root, 'Library/Release/gone.flac')

    await expect(actions.openFile({ path: filePath })).resolves.toMatchObject({
      ok: false,
      reason: 'missing',
      message: 'The file does not exist.',
    })
    expect(openPath).not.toHaveBeenCalled()
  })

  it('plans and trashes the whole release folder when it holds only this release', async () => {
    const first = await writeFile('Library/Release/CD1/01.flac')
    const second = await writeFile('Library/Release/CD2/01.flac')
    await writeFile('Library/Release/cover.jpg')
    await writeFile('Library/Release/CD1/rip.log')
    const releaseFolder = path.join(root, 'Library/Release')
    const { actions, trashItem } = actionsWith({
      protectedFolders: [path.join(root, 'Library')],
    })
    const request = { sourcePath: releaseFolder, filePaths: [first, second] }

    await expect(actions.planReleaseTrash(request)).resolves.toMatchObject({
      mode: 'folder',
      folderPath: releaseFolder,
      audioFiles: [first, second],
      missingFiles: [],
      otherFileCount: 2,
      otherFileSamples: [path.join('CD1', 'rip.log'), 'cover.jpg'],
      foreignAudioFileCount: 0,
    })
    await expect(
      actions.trashRelease({
        ...request,
        planId: (await actions.planReleaseTrash(request)).planId,
      }),
    ).resolves.toEqual({
      ok: true,
      mode: 'folder',
      trashedPaths: [releaseFolder],
      failedPath: null,
    })
    expect(trashItem).toHaveBeenCalledTimes(1)
  })

  it('trashes only the release files when the folder holds other audio', async () => {
    const own = await writeFile('Library/Mixed/01.flac')
    await writeFile('Library/Mixed/other-release.mp3')
    const { actions, trashItem } = actionsWith()
    const request = {
      sourcePath: path.join(root, 'Library/Mixed'),
      filePaths: [own],
    }

    await expect(actions.planReleaseTrash(request)).resolves.toMatchObject({
      mode: 'files',
      audioFiles: [own],
      otherFileCount: 0,
      foreignAudioFileCount: 1,
    })
    await expect(
      actions.trashRelease({
        ...request,
        planId: (await actions.planReleaseTrash(request)).planId,
      }),
    ).resolves.toMatchObject({
      ok: true,
      mode: 'files',
      trashedPaths: [own],
    })
    expect(trashItem).toHaveBeenCalledWith(own)
  })

  it('never trashes an import source folder or the home folder', async () => {
    const libraryFile = await writeFile('Library/01.flac')
    const homeFile = path.join(home, 'Music/01.flac')
    await fs.mkdir(path.dirname(homeFile), { recursive: true })
    await fs.writeFile(homeFile, 'audio')
    const { actions } = actionsWith({
      protectedFolders: [path.join(root, 'Library'), path.join(home, 'Music')],
    })

    await expect(
      actions.planReleaseTrash({
        sourcePath: path.join(root, 'Library'),
        filePaths: [libraryFile],
      }),
    ).resolves.toMatchObject({ mode: 'files', audioFiles: [libraryFile] })
    await expect(
      actions.planReleaseTrash({ sourcePath: home, filePaths: [homeFile] }),
    ).resolves.toMatchObject({ mode: 'files', audioFiles: [homeFile] })
  })

  it('rejects release files that no import scan captured', async () => {
    const filePath = await writeFile('Library/Release/01.flac')
    const { actions, trashItem } = actionsWith({ trusted: () => false })

    await expect(
      actions.planReleaseTrash({
        sourcePath: path.dirname(filePath),
        filePaths: [filePath],
      }),
    ).rejects.toThrow('Release files must be captured by an import scan.')
    await expect(actions.planReleaseTrash({ filePaths: [] })).rejects.toThrow(
      'At least one release file is required.',
    )
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('requires the exact displayed plan before trashing', async () => {
    const own = await writeFile('Library/Release/01.flac')
    const { actions, trashItem } = actionsWith()
    await expect(actions.trashRelease({ filePaths: [own] })).rejects.toThrow(
      /confirmation/i,
    )
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('rejects a files-only plan when the folder becomes eligible', async () => {
    const own = await writeFile('Library/Mixed/01.flac')
    const foreign = await writeFile('Library/Mixed/other.mp3')
    const { actions, trashItem } = actionsWith()
    const request = { sourcePath: path.dirname(own), filePaths: [own] }
    const plan = await actions.planReleaseTrash(request)
    await fs.unlink(foreign)
    await expect(
      actions.trashRelease({ ...request, planId: plan.planId }),
    ).rejects.toThrow(/changed/i)
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('rejects added files outside the displayed five-file sample', async () => {
    const own = await writeFile('Library/Release/01.flac')
    for (let i = 0; i < 6; i++) await writeFile(`Library/Release/cover${i}.jpg`)
    const { actions, trashItem } = actionsWith()
    const request = { sourcePath: path.dirname(own), filePaths: [own] }
    const plan = await actions.planReleaseTrash(request)
    await fs.rename(
      path.join(path.dirname(own), 'cover5.jpg'),
      path.join(path.dirname(own), 'cover6.jpg'),
    )
    await expect(
      actions.trashRelease({ ...request, planId: plan.planId }),
    ).rejects.toThrow(/changed/i)
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('consumes a plan once even for concurrent confirmation calls', async () => {
    const own = await writeFile('Library/Release/01.flac')
    const { actions, trashItem } = actionsWith()
    const request = { sourcePath: path.dirname(own), filePaths: [own] }
    const plan = await actions.planReleaseTrash(request)
    const results = await Promise.allSettled([
      actions.trashRelease({ ...request, planId: plan.planId }),
      actions.trashRelease({ ...request, planId: plan.planId }),
    ])
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1)
    expect(trashItem).toHaveBeenCalledTimes(1)
  })

  it('reports the files trashed before a failure', async () => {
    const first = await writeFile('Library/Mixed/01.flac')
    const second = await writeFile('Library/Mixed/02.flac')
    await writeFile('Library/Mixed/other.mp3')
    const trashItem = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Permission denied'))
    const { actions } = actionsWith({ trashItem })

    const request = {
      sourcePath: path.join(root, 'Library/Mixed'),
      filePaths: [first, second],
    }
    const plan = await actions.planReleaseTrash(request)
    await expect(
      actions.trashRelease({ ...request, planId: plan.planId }),
    ).resolves.toEqual({
      ok: false,
      mode: 'files',
      trashedPaths: [first],
      failedPath: second,
      message: 'Permission denied',
    })
  })

  it('plans every loose file folder under one plan and trashes each', async () => {
    const whole = await writeFile('Library/Whole/01.flac')
    await writeFile('Library/Whole/cover.jpg')
    const partial = await writeFile('Library/Partial/01.flac')
    await writeFile('Library/Partial/kept.mp3')
    const { actions, trashItem } = actionsWith()
    const request = {
      groups: [
        { sourcePath: path.dirname(whole), filePaths: [whole] },
        { sourcePath: path.dirname(partial), filePaths: [partial] },
      ],
    }

    const plan = await actions.planLooseFileTrash(request)
    expect(plan.groups).toMatchObject([
      { mode: 'folder', audioFiles: [whole], otherFileCount: 1 },
      { mode: 'files', audioFiles: [partial], foreignAudioFileCount: 1 },
    ])
    await expect(
      actions.trashLooseFiles({ ...request, planId: plan.planId }),
    ).resolves.toEqual({
      ok: true,
      groups: [
        {
          ok: true,
          mode: 'folder',
          trashedPaths: [path.dirname(whole)],
          failedPath: null,
        },
        { ok: true, mode: 'files', trashedPaths: [partial], failedPath: null },
      ],
      failedPath: null,
    })
    expect(trashItem).toHaveBeenCalledTimes(2)
  })

  it('keeps one loose file plan valid however many folders it covers', async () => {
    const files = []
    for (let i = 0; i < 70; i++)
      files.push(await writeFile(`Library/F${i}/01.flac`))
    const { actions, trashItem } = actionsWith()
    const request = {
      groups: files.map((filePath) => ({
        sourcePath: path.dirname(filePath),
        filePaths: [filePath],
      })),
    }

    const plan = await actions.planLooseFileTrash(request)

    expect(plan.groups).toHaveLength(70)
    await expect(
      actions.trashLooseFiles({ ...request, planId: plan.planId }),
    ).resolves.toMatchObject({ ok: true })
    expect(trashItem).toHaveBeenCalledTimes(70)
  })

  it('moves no loose files when any planned folder changed', async () => {
    const first = await writeFile('Library/A/01.flac')
    const second = await writeFile('Library/B/01.flac')
    const { actions, trashItem } = actionsWith()
    const request = {
      groups: [
        { sourcePath: path.dirname(first), filePaths: [first] },
        { sourcePath: path.dirname(second), filePaths: [second] },
      ],
    }
    const plan = await actions.planLooseFileTrash(request)
    await writeFile('Library/B/new.mp3')

    await expect(
      actions.trashLooseFiles({ ...request, planId: plan.planId }),
    ).rejects.toThrow(/changed/i)
    await expect(actions.planLooseFileTrash({ groups: [] })).rejects.toThrow(
      'At least one loose file folder is required.',
    )
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('stops at the first loose file folder that fails', async () => {
    const first = await writeFile('Library/A/01.flac')
    const second = await writeFile('Library/B/01.flac')
    const trashItem = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Permission denied'))
    const { actions } = actionsWith({ trashItem })
    const request = {
      groups: [
        { sourcePath: path.dirname(first), filePaths: [first] },
        { sourcePath: path.dirname(second), filePaths: [second] },
      ],
    }
    const plan = await actions.planLooseFileTrash(request)

    await expect(
      actions.trashLooseFiles({ ...request, planId: plan.planId }),
    ).resolves.toMatchObject({
      ok: false,
      groups: [
        { ok: true, trashedPaths: [path.dirname(first)] },
        { ok: false, trashedPaths: [], failedPath: path.dirname(second) },
      ],
      failedPath: path.dirname(second),
      message: 'Permission denied',
    })
  })

  it('stops before a later folder that changed during earlier moves', async () => {
    const first = await writeFile('Library/A/01.flac')
    const second = await writeFile('Library/B/01.flac')
    const trashItem = vi.fn().mockImplementationOnce(async () => {
      await writeFile('Library/B/new.mp3')
    })
    const { actions } = actionsWith({ trashItem })
    const request = {
      groups: [
        { sourcePath: path.dirname(first), filePaths: [first] },
        { sourcePath: path.dirname(second), filePaths: [second] },
      ],
    }
    const plan = await actions.planLooseFileTrash(request)

    await expect(
      actions.trashLooseFiles({ ...request, planId: plan.planId }),
    ).resolves.toMatchObject({
      ok: false,
      groups: [{ ok: true, trashedPaths: [path.dirname(first)] }],
      failedPath: path.dirname(second),
      message: expect.stringMatching(/changed/i),
    })
    expect(trashItem).toHaveBeenCalledTimes(1)
  })

  it('reports earlier moves when a later folder can no longer be inspected', async () => {
    const first = await writeFile('Library/A/01.flac')
    const second = await writeFile('Library/B/01.flac')
    const trashItem = vi.fn().mockImplementationOnce(async () => {
      await fs.rm(path.dirname(second), { recursive: true, force: true })
    })
    const { actions } = actionsWith({ trashItem })
    const request = {
      groups: [
        { sourcePath: path.dirname(first), filePaths: [first] },
        { sourcePath: path.dirname(second), filePaths: [second] },
      ],
    }
    const plan = await actions.planLooseFileTrash(request)

    await expect(
      actions.trashLooseFiles({ ...request, planId: plan.planId }),
    ).resolves.toMatchObject({
      ok: false,
      groups: [{ ok: true, trashedPaths: [path.dirname(first)] }],
      message: expect.stringMatching(/changed/i),
    })
    expect(trashItem).toHaveBeenCalledTimes(1)
  })

  it('reports earlier moves when inspecting a later folder throws', async () => {
    const first = await writeFile('Library/A/01.flac')
    const second = await writeFile('Library/B/01.flac')
    let failInspection = false
    const fileSystem = {
      ...fs,
      lstat: async (filePath) => {
        if (failInspection) throw new Error('EACCES: permission denied')
        return await fs.lstat(filePath)
      },
    }
    const trashItem = vi.fn().mockImplementationOnce(async () => {
      failInspection = true
    })
    const { actions } = actionsWith({ trashItem, fileSystem })
    const request = {
      groups: [
        { sourcePath: path.dirname(first), filePaths: [first] },
        { sourcePath: path.dirname(second), filePaths: [second] },
      ],
    }
    const plan = await actions.planLooseFileTrash(request)

    await expect(
      actions.trashLooseFiles({ ...request, planId: plan.planId }),
    ).resolves.toMatchObject({
      ok: false,
      groups: [{ ok: true, trashedPaths: [path.dirname(first)] }],
      failedPath: path.dirname(second),
      message: expect.stringMatching(/changed/i),
    })
    expect(trashItem).toHaveBeenCalledTimes(1)
  })
})
