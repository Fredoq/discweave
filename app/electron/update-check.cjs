const { readBoundedJson } = require('./discover-json.cjs')

const latestReleaseUrl =
  'https://api.github.com/repos/Fredoq/discweave/releases/latest'
const releasePagePrefix = 'https://github.com/Fredoq/discweave/releases/'
const maxResponseBytes = 512 * 1024
const requestTimeoutMs = 10_000
const versionPattern = /^v?(\d+)\.(\d+)\.(\d+)$/

function parseVersion(value) {
  const match = typeof value === 'string' && versionPattern.exec(value.trim())
  return match ? match.slice(1, 4).map(Number) : null
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index]
  }
  return 0
}

function formatVersion(parts) {
  return parts.join('.')
}

function trustedReleaseUrl(value) {
  if (typeof value !== 'string' || !value.startsWith(releasePagePrefix)) {
    return null
  }
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname === 'github.com'
      ? url.toString()
      : null
  } catch {
    return null
  }
}

function createUpdateCheck({
  currentVersion,
  isPackaged,
  fetchImpl = globalThis.fetch,
  timeoutMs = requestTimeoutMs,
  preferences = null,
}) {
  let pending = null

  async function fetchLatestRelease() {
    const response = await fetchImpl(latestReleaseUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'DiscWeave-Desktop',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return null
    return await readBoundedJson(
      response,
      maxResponseBytes,
      'The release response is too large.',
    )
  }

  async function runCheck() {
    const current = parseVersion(currentVersion)
    if (!isPackaged || !current) return { status: 'unavailable' }

    let release
    try {
      release = await fetchLatestRelease()
    } catch {
      return { status: 'unavailable' }
    }

    const latest = parseVersion(release?.tag_name)
    const releaseUrl = trustedReleaseUrl(release?.html_url)
    if (!latest || !releaseUrl || release.draft || release.prerelease) {
      return { status: 'unavailable' }
    }

    if (compareVersions(latest, current) <= 0) {
      return { status: 'up-to-date', currentVersion: formatVersion(current) }
    }

    return {
      status: 'update-available',
      currentVersion: formatVersion(current),
      latestVersion: formatVersion(latest),
      releaseUrl,
    }
  }

  async function dismissedVersion() {
    try {
      return (await preferences?.read())?.dismissedVersion ?? null
    } catch {
      return null
    }
  }

  return {
    // One network check per app launch is enough; later calls reuse it.
    async check() {
      pending ??= runCheck()
      const result = await pending
      if (
        result.status === 'update-available' &&
        result.latestVersion === (await dismissedVersion())
      ) {
        return { status: 'dismissed', currentVersion: result.currentVersion }
      }
      return result
    },
    async dismiss(version) {
      const parsed = parseVersion(version)
      if (!parsed) throw new Error('A release version is required.')
      await preferences?.write({ dismissedVersion: formatVersion(parsed) })
    },
  }
}

// Stored under userData because the renderer origin changes every launch
// (the desktop server binds a random port), so localStorage would not persist.
function createUpdatePreferences({ fs, filePath }) {
  return {
    async read() {
      try {
        const value = JSON.parse(await fs.readFile(filePath, 'utf8'))
        return typeof value?.dismissedVersion === 'string'
          ? { dismissedVersion: value.dismissedVersion }
          : {}
      } catch {
        return {}
      }
    },
    async write(value) {
      await fs.writeFile(filePath, JSON.stringify(value), 'utf8')
    },
  }
}

function registerUpdateCheckIpc({ ipcMain, updateCheck, isOwnedSender }) {
  function validate(event) {
    if (!isOwnedSender(event.sender)) {
      throw new Error(
        'Update checks are available only in the application window',
      )
    }
  }
  ipcMain.handle('discweave:updates:check', async (event) => {
    validate(event)
    return await updateCheck.check()
  })
  ipcMain.handle('discweave:updates:dismiss', async (event, version) => {
    validate(event)
    await updateCheck.dismiss(version)
  })
}

module.exports = {
  compareVersions,
  createUpdateCheck,
  createUpdatePreferences,
  latestReleaseUrl,
  parseVersion,
  registerUpdateCheckIpc,
}
