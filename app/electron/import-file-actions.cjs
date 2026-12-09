const { randomUUID } = require('node:crypto')
const os = require('node:os')
const path = require('node:path')

const audioExtensions = new Set(['.flac', '.mp3', '.wav', '.ogg', '.m4a'])
const otherFileSampleLimit = 5
const maxPendingPlans = 64

// Import drafts are not in the catalog yet, so their files are trusted only
// when a scan of this desktop shell captured them.
function createImportFileActions({
  fs,
  shell,
  isTrustedFilePath,
  protectedFolders = async () => [],
  homeDirectory = os.homedir(),
}) {
  const pendingPlans = new Map()
  return {
    openFile,
    planReleaseTrash,
    trashRelease,
    planLooseFileTrash,
    trashLooseFiles,
  }

  async function openFile(request) {
    const filePath = normalizedAbsolutePath(request?.path)
    if (!filePath) {
      return failure('invalid-path', 'A valid absolute file path is required.')
    }
    if (!(await isTrustedFilePath(filePath))) {
      return failure(
        'invalid-path',
        'This file was not captured by an import scan.',
        filePath,
      )
    }

    const stat = await safeStat(filePath)
    if (!stat) {
      return failure('missing', 'The file does not exist.', filePath)
    }
    if (!stat.isFile()) {
      return failure('not-file', 'The path is not a file.', filePath)
    }

    try {
      const errorMessage = await shell.openPath(filePath)
      return errorMessage
        ? failure('system-error', errorMessage, filePath)
        : { ok: true, path: filePath }
    } catch (error) {
      return failure(
        'system-error',
        errorMessage(error, 'The system could not open this file.'),
        filePath,
      )
    }
  }

  async function planReleaseTrash(request) {
    const snapshot = await inspectReleaseTrash(request)
    return { ...snapshot.plan, planId: rememberPlan(snapshot) }
  }

  // Loose files from many folders share one plan, so a single confirmation
  // covers every folder no matter how many there are.
  async function planLooseFileTrash(request) {
    const snapshots = await inspectLooseFileTrash(request)
    return {
      planId: rememberPlan(snapshots),
      groups: snapshots.map((snapshot) => snapshot.plan),
    }
  }

  function rememberPlan(snapshot) {
    const planId = randomUUID()
    if (pendingPlans.size >= maxPendingPlans)
      pendingPlans.delete(pendingPlans.keys().next().value)
    pendingPlans.set(planId, JSON.stringify(snapshot))
    return planId
  }

  function takePlan(planId) {
    const expected = pendingPlans.get(planId)
    pendingPlans.delete(planId)
    if (!expected) {
      throw new Error(
        'A new Trash confirmation is required. Close the dialog and try again.',
      )
    }
    return expected
  }

  async function inspectLooseFileTrash(request) {
    const groups = Array.isArray(request?.groups) ? request.groups : []
    if (groups.length === 0) {
      throw new Error('At least one loose file folder is required.')
    }

    return await Promise.all(groups.map(inspectReleaseTrash))
  }

  async function inspectReleaseTrash(request) {
    const filePaths = uniquePaths(request?.filePaths)
    if (filePaths.length === 0) {
      throw new Error('At least one release file is required.')
    }

    const files = await Promise.all(
      filePaths.map(async (filePath) => ({
        filePath,
        isTrusted: await isTrustedFilePath(filePath),
        stat: await safeStat(filePath),
      })),
    )
    if (files.some((file) => !file.isTrusted)) {
      throw new Error('Release files must be captured by an import scan.')
    }
    const existingFiles = files
      .filter((file) => file.stat?.isFile())
      .map((file) => file.filePath)
    const missingFiles = files
      .filter((file) => !file.stat?.isFile())
      .map((file) => file.filePath)

    const folderPath = await releaseFolder(request?.sourcePath, filePaths)
    const listing = folderPath ? await listFolderFiles(folderPath) : null
    const foreignAudioFiles = listing
      ? listing.audioFiles.filter((filePath) => !filePaths.includes(filePath))
      : []
    const canTrashFolder = Boolean(listing) && foreignAudioFiles.length === 0
    const otherFiles = canTrashFolder ? listing.otherFiles : []

    const plan = {
      mode: canTrashFolder ? 'folder' : 'files',
      folderPath: folderPath ?? commonParent(filePaths),
      audioFiles: existingFiles,
      missingFiles,
      otherFileCount: otherFiles.length,
      otherFileSamples: otherFiles
        .slice(0, otherFileSampleLimit)
        .map((filePath) => path.relative(folderPath, filePath)),
      foreignAudioFileCount: foreignAudioFiles.length,
    }
    const snapshotPaths = canTrashFolder
      ? [folderPath, ...listing.allPaths].sort((left, right) =>
          left.localeCompare(right),
        )
      : [...existingFiles].sort((left, right) => left.localeCompare(right))
    const identities = await Promise.all(
      snapshotPaths.map(async (filePath) => {
        const stat = await fs.lstat(filePath)
        return [
          filePath,
          stat.dev,
          stat.ino,
          stat.mode,
          stat.size,
          stat.mtimeMs,
        ]
      }),
    )
    return { plan, identities }
  }

  async function trashRelease(request) {
    const expected = takePlan(request?.planId)
    const snapshot = await inspectReleaseTrash(request)
    if (JSON.stringify(snapshot) !== expected) {
      throw new Error(
        'The release files changed. Close the dialog and confirm a new plan.',
      )
    }
    return await trashPlanTargets(snapshot.plan)
  }

  async function trashLooseFiles(request) {
    const expected = takePlan(request?.planId)
    const snapshots = await inspectLooseFileTrash(request)
    if (JSON.stringify(snapshots) !== expected) {
      throw new Error(
        'The loose files changed. Close the dialog and confirm a new plan.',
      )
    }

    return await trashLooseFolders(request.groups, snapshots, 0, [])
  }

  // Folders move one at a time, in order. Earlier moves take time, so each
  // folder after the first is checked again right before its own move.
  async function trashLooseFolders(requests, snapshots, index, groups) {
    if (index >= snapshots.length) {
      return { ok: true, groups, failedPath: null }
    }

    const { plan } = snapshots[index]
    if (index > 0 && !(await stillMatches(requests[index], snapshots[index]))) {
      return {
        ok: false,
        groups,
        failedPath: plan.folderPath,
        message:
          'The loose files changed while moving. Close the dialog and confirm a new plan.',
      }
    }

    const result = await trashPlanTargets(plan)
    const done = [...groups, result]
    if (!result.ok) {
      return {
        ok: false,
        groups: done,
        failedPath: result.failedPath,
        message: result.message,
      }
    }
    return await trashLooseFolders(requests, snapshots, index + 1, done)
  }

  // A folder that cannot be inspected any more counts as changed, so the
  // folders already moved are still reported.
  async function stillMatches(request, snapshot) {
    try {
      return (
        JSON.stringify(await inspectReleaseTrash(request)) ===
        JSON.stringify(snapshot)
      )
    } catch {
      return false
    }
  }

  async function trashPlanTargets(plan) {
    const targets =
      plan.mode === 'folder' ? [plan.folderPath] : [...plan.audioFiles]
    const trashedPaths = []

    for (const target of targets) {
      try {
        await shell.trashItem(target)
        trashedPaths.push(target)
      } catch (error) {
        return {
          ok: false,
          mode: plan.mode,
          trashedPaths,
          failedPath: target,
          message: errorMessage(error, 'The system could not move this item.'),
        }
      }
    }

    return { ok: true, mode: plan.mode, trashedPaths, failedPath: null }
  }

  // The scan's release root is preferred; it falls back to the files' common
  // parent when the root is protected, as for loose-file drafts.
  async function releaseFolder(sourcePath, filePaths) {
    const protectedPaths = (await protectedFolders())
      .map(normalizedAbsolutePath)
      .filter(Boolean)
    const candidates = [
      normalizedAbsolutePath(sourcePath),
      commonParent(filePaths),
    ]

    for (const candidate of candidates) {
      if (
        candidate &&
        filePaths.every((filePath) => isInside(candidate, filePath)) &&
        !isUnsafeFolder(candidate, protectedPaths) &&
        (await safeStat(candidate))?.isDirectory()
      ) {
        return candidate
      }
    }

    return null
  }

  function isUnsafeFolder(folderPath, protectedPaths) {
    return (
      folderPath === path.parse(folderPath).root ||
      isInside(folderPath, homeDirectory) ||
      folderPath === path.resolve(homeDirectory) ||
      protectedPaths.some(
        (protectedPath) =>
          protectedPath === folderPath || isInside(folderPath, protectedPath),
      )
    )
  }

  async function listFolderFiles(folderPath) {
    const audioFiles = []
    const otherFiles = []
    const allPaths = []
    const pending = [folderPath]

    while (pending.length > 0) {
      const directory = pending.pop()
      let entries
      try {
        entries = await fs.readdir(directory, { withFileTypes: true })
      } catch {
        return null
      }

      for (const entry of entries) {
        const entryPath = path.join(directory, entry.name)
        allPaths.push(entryPath)
        if (entry.isDirectory()) {
          pending.push(entryPath)
        } else if (
          audioExtensions.has(path.extname(entry.name).toLowerCase())
        ) {
          audioFiles.push(entryPath)
        } else {
          otherFiles.push(entryPath)
        }
      }
    }

    otherFiles.sort((left, right) => left.localeCompare(right))
    audioFiles.sort((left, right) => left.localeCompare(right))
    return { audioFiles, otherFiles, allPaths }
  }

  async function safeStat(filePath) {
    try {
      return await fs.stat(filePath)
    } catch {
      return null
    }
  }
}

function uniquePaths(filePaths) {
  if (!Array.isArray(filePaths)) {
    return []
  }

  const paths = filePaths.map(normalizedAbsolutePath)
  if (paths.some((filePath) => !filePath)) {
    throw new Error('Release file paths must be absolute.')
  }

  return [...new Set(paths)]
}

function commonParent(filePaths) {
  if (filePaths.length === 0) {
    return null
  }

  let parent = path.dirname(filePaths[0])
  while (!filePaths.every((filePath) => isInside(parent, filePath))) {
    const next = path.dirname(parent)
    if (next === parent) {
      return null
    }
    parent = next
  }

  return parent
}

function isInside(folderPath, filePath) {
  const relativePath = path.relative(folderPath, filePath)
  return (
    Boolean(relativePath) &&
    !relativePath.startsWith('..') &&
    !path.isAbsolute(relativePath)
  )
}

function normalizedAbsolutePath(filePath) {
  if (typeof filePath !== 'string') {
    return null
  }

  const trimmed = filePath.trim()
  if (
    !trimmed ||
    trimmed.startsWith('//') ||
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ||
    !path.isAbsolute(trimmed)
  ) {
    return null
  }

  return path.resolve(trimmed)
}

function failure(reason, message, filePath) {
  return filePath
    ? { ok: false, path: filePath, reason, message }
    : { ok: false, reason, message }
}

function errorMessage(error, fallback) {
  return error instanceof Error && error.message ? error.message : fallback
}

module.exports = { createImportFileActions }
