const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  safeStorage,
} = require('electron')
const fsp = require('node:fs/promises')
const http = require('node:http')
const https = require('node:https')
const path = require('node:path')
const {
  registerUnsavedChangesGuard,
  registerConfirmedQuit,
} = require('./unsaved-changes.cjs')
const { createBackendRuntime } = require('./backend-runtime.cjs')
const { resolveBackendBaseUrl } = require('./backend-config.cjs')
const {
  isApiProxyRequestUrl,
  resolveBackendProxyRequest,
} = require('./backend-proxy-url.cjs')
const { splitSetCookie } = require('./set-cookie-header.cjs')
const {
  applyLocalEdits,
  inspectLocalFile,
  previewLocalEdits,
} = require('./local-edits.cjs')
const {
  createPlaylistExportHandlers,
  withPlaylistLookupDeadline,
  registerPlaylistExportIpc,
} = require('./playlist-export.cjs')
const { createLocalFileOpenHandler } = require('./local-file-open.cjs')
const { createLocalFileTrust } = require('./local-file-trust.cjs')
const { createImportFileActions } = require('./import-file-actions.cjs')
const { createImportScanAccess } = require('./import-scan-access.cjs')
const { createFolderWatch } = require('./folder-watch.cjs')
const { scanFolder } = require('./scanner.cjs')
const { createDiscoverVault } = require('./discover-vault.cjs')
const { createDiscoverProvider } = require('./discover-provider.cjs')
const { createDiscoverBroker } = require('./discover-broker.cjs')
const { registerDiscoverIpc } = require('./discover-ipc.cjs')
const {
  registerPlaylistSuggestionIpc,
} = require('./playlist-suggestion-ipc.cjs')
const {
  createPlaylistSuggestionBroker,
} = require('./playlist-suggestion-broker.cjs')
const {
  createPlaylistSuggestionProvider,
} = require('./playlist-suggestion-provider.cjs')
const {
  createPlaylistSuggestionCatalog,
} = require('./playlist-suggestion-catalog.cjs')
const { readBoundedJson } = require('./discover-json.cjs')
const {
  createUpdateCheck,
  createUpdatePreferences,
  registerUpdateCheckIpc,
} = require('./update-check.cjs')
let discoverOrigin = null
let discoverBroker = null

let backendBaseUrl = resolveBackendBaseUrl()
let backendRuntime = null
const devServerUrl = process.env.DISCWEAVE_DESKTOP_DEV_SERVER
const loopbackHttpProtocol = 'http'
const staticRequestBaseUrl = 'discweave-static://local'
const cookieJar = new Map()
const importScanAccess = createImportScanAccess({
  dialog,
  manifestRoot: scanManifestRoot,
  scanFolder,
})
const folderWatchChangedChannel = 'discweave:imports:watch:changed'
let folderWatch = null
const strippedProxyResponseHeaders = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'set-cookie',
  'transfer-encoding',
])
const exportDownloads = {
  csv: {
    accept: 'application/zip',
    defaultPath: 'discweave-export-csv.zip',
    endpoint: '/api/exports/csv',
    filters: [{ name: 'ZIP archives', extensions: ['zip'] }],
    title: 'Save CSV export',
  },
  json: {
    accept: 'application/json',
    defaultPath: 'discweave-export.json',
    endpoint: '/api/exports/json',
    filters: [{ name: 'JSON files', extensions: ['json'] }],
    title: 'Save JSON export',
  },
}

let desktopServer = null
let localFileTrust = null
let importFileActions = null

app.whenReady().then(async () => {
  backendRuntime = await createSafeBackendRuntime(app)
  if (
    !process.env.DISCWEAVE_API_BASE_URL &&
    backendRuntime.getStatus().health !== 'external'
  ) {
    backendBaseUrl = backendRuntime.baseUrl
  }
  const appUrl = devServerUrl ?? (await startDesktopServer())
  discoverOrigin = new URL(appUrl).origin
  discoverBroker = createDiscoverBroker({
    vault: createDiscoverVault({
      safeStorage,
      storePath: path.join(app.getPath('userData'), 'discover-credentials.enc'),
    }),
    provider: createDiscoverProvider({}),
    backend: fetchDiscoverBackend,
  })
  registerDiscoverIpc({
    ipcMain,
    broker: discoverBroker,
    trustedOrigin: () => discoverOrigin,
    isOwnedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => window.webContents === sender,
      ),
  })
  registerPlaylistSuggestionIpc({
    ipcMain,
    broker: createPlaylistSuggestionBroker({
      discoverBroker,
      provider: createPlaylistSuggestionProvider({}),
      loadCatalog: loadPlaylistSuggestionCatalogForSender,
    }),
    trustedOrigin: () => discoverOrigin,
    isOwnedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => window.webContents === sender,
      ),
  })
  registerPlaylistExportIpc({
    ipcMain,
    trustedOrigin: () => discoverOrigin,
    isOwnedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => window.webContents === sender,
      ),
    handlers: createPlaylistExportHandlers({
      fs: fsp,
      dialog,
      validateSender: () => {},
      resolveTrack: (event, trackId) =>
        fetchPlaylistExportTrack(event.sender, trackId),
      resolveTrustedFile: (event, fileId) =>
        fetchTrustedLocalAudioFile(event.sender, fileId),
      isTrustedFile: (file) => currentLocalFileTrust().isTrustedFile(file),
    }),
  })
  registerUpdateCheckIpc({
    ipcMain,
    updateCheck: createUpdateCheck({
      currentVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      preferences: createUpdatePreferences({
        fs: fsp,
        filePath: path.join(app.getPath('userData'), 'update-check.json'),
      }),
    }),
    isOwnedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => window.webContents === sender,
      ),
  })
  await currentFolderWatch().start()
  createWindow(appUrl)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(appUrl)
    }
  })
})

async function createSafeBackendRuntime(appInstance) {
  try {
    return await createBackendRuntime(appInstance)
  } catch (error) {
    console.error('DiscWeave local backend failed to start.', error)
    return {
      baseUrl: backendBaseUrl,
      getStatus: () => ({
        baseUrl: backendBaseUrl,
        health: 'failed',
        message:
          error instanceof Error
            ? error.message
            : 'Local backend failed to start.',
      }),
      requestHeaders: () => ({}),
      stop: () => {},
    }
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

registerConfirmedQuit(app, () => {
  discoverBroker?.cancel()
  folderWatch?.stop()
  desktopServer?.close()
  backendRuntime?.stop()
})

ipcMain.handle(
  'discweave:imports:pick-and-scan',
  async (_event, options) => await importScanAccess.pickAndScan(options),
)

ipcMain.handle(
  'discweave:imports:rescan-source',
  async (_event, sourceRoot, options) =>
    await importScanAccess.rescanSource(sourceRoot, options),
)

function currentFolderWatch() {
  folderWatch ??= createFolderWatch({
    storePath: path.join(
      app.getPath('userData'),
      'watched-import-folders.json',
    ),
    scanFolder,
    manifestRoot: scanManifestRoot,
    confirmSourceRoot: importScanAccess.confirmWatchedSourceRoot,
    pickSourceRoot: importScanAccess.pickSourceRoot,
    trustSourceRoot: importScanAccess.trustSourceRoot,
    trustScan: importScanAccess.trustScan,
    notifyChanged: (sourceRoot) => {
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send(folderWatchChangedChannel, sourceRoot)
      }
    },
  })
  return folderWatch
}

ipcMain.handle(
  'discweave:imports:watch:list',
  async () => await currentFolderWatch().list(),
)
ipcMain.handle(
  'discweave:imports:watch:add',
  async (_event, request) => await currentFolderWatch().add(request),
)
ipcMain.handle(
  'discweave:imports:watch:remove',
  async (_event, sourceRoot) => await currentFolderWatch().remove(sourceRoot),
)
ipcMain.handle(
  'discweave:imports:watch:update',
  async (_event, sourceRoot, patch) =>
    await currentFolderWatch().update(sourceRoot, patch),
)
ipcMain.handle(
  'discweave:imports:watch:snapshot',
  async (_event, sourceRoot) => await currentFolderWatch().snapshot(sourceRoot),
)
ipcMain.handle(
  'discweave:imports:watch:scan-files',
  async (_event, sourceRoot, filePaths) =>
    await currentFolderWatch().scanFiles(sourceRoot, filePaths),
)

function scanManifestRoot() {
  return path.join(app.getPath('userData'), 'scan-manifests')
}

function localEditOperationLogRoot() {
  return path.join(app.getPath('userData'), 'local-edit-operation-logs')
}

function currentLocalFileTrust() {
  localFileTrust ??= createLocalFileTrust({
    storePath: path.join(app.getPath('userData'), 'local-file-trust.json'),
    legacyOperationLogRoot: localEditOperationLogRoot(),
    isScanTrustedPath: async (filePath) =>
      await importScanAccess.isTrustedFilePath(filePath),
  })
  return localFileTrust
}

ipcMain.handle('discweave:exports:download', async (event, format) => {
  if (typeof format !== 'string' || !Object.hasOwn(exportDownloads, format)) {
    throw new Error('Unsupported export format.')
  }

  const download = exportDownloads[format]
  const result = await dialog.showSaveDialog({
    defaultPath: download.defaultPath,
    filters: download.filters,
    title: download.title,
  })

  if (result.canceled || !result.filePath) {
    return { cancelled: true }
  }

  const content = await fetchExportContent(download, event.sender)
  await fsp.writeFile(result.filePath, content)
  return { cancelled: false, path: result.filePath }
})

ipcMain.handle(
  'discweave:backend:status',
  async () => backendRuntime?.getStatus() ?? { health: 'external' },
)

ipcMain.handle('discweave:local-edits:inspect', async (event, request) => {
  await validateLocalInspectAccess(event.sender, request)
  return await inspectLocalFile(request)
})

ipcMain.handle('discweave:local-edits:preview', async (event, request) => {
  await validateLocalEditAccess(event.sender, request)
  return await previewLocalEdits(request)
})

ipcMain.handle('discweave:local-edits:apply', async (event, request) => {
  await validateLocalEditAccess(event.sender, request)
  const result = await applyLocalEdits(request, {
    logRoot: localEditOperationLogRoot(),
  })
  await currentLocalFileTrust().trustEditedFiles(result?.files ?? [])
  return result
})

function currentImportFileActions() {
  importFileActions ??= createImportFileActions({
    fs: fsp,
    shell,
    isTrustedFilePath: async (filePath) =>
      await importScanAccess.isTrustedFilePath(filePath),
    protectedFolders: async () => [
      ...importScanAccess.sourceRoots(),
      ...(await currentFolderWatch().list()).map((folder) => folder.sourceRoot),
    ],
  })
  return importFileActions
}

ipcMain.handle(
  'discweave:imports:open-file',
  async (_event, request) => await currentImportFileActions().openFile(request),
)
ipcMain.handle(
  'discweave:imports:plan-release-trash',
  async (_event, request) =>
    await currentImportFileActions().planReleaseTrash(request),
)
ipcMain.handle(
  'discweave:imports:trash-release',
  async (_event, request) =>
    await currentImportFileActions().trashRelease(request),
)
ipcMain.handle(
  'discweave:imports:plan-loose-file-trash',
  async (_event, request) =>
    await currentImportFileActions().planLooseFileTrash(request),
)
ipcMain.handle(
  'discweave:imports:trash-loose-files',
  async (_event, request) =>
    await currentImportFileActions().trashLooseFiles(request),
)

ipcMain.handle(
  'discweave:local-files:open',
  createLocalFileOpenHandler({
    fs: fsp,
    isTrustedFile: async (file) =>
      await currentLocalFileTrust().isTrustedFile(file),
    resolveTrustedFile: async (event, localAudioFileId) =>
      await fetchTrustedLocalAudioFile(event.sender, localAudioFileId),
    shell,
  }),
)

function createWindow(appUrl) {
  const window = new BrowserWindow({
    height: 960,
    minHeight: 720,
    minWidth: 1120,
    title: 'DiscWeave',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
    },
    width: 1440,
  })

  registerUnsavedChangesGuard(window, dialog)

  const allowedOrigin = new URL(appUrl).origin
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isTrustedNavigation(url, allowedOrigin)) {
      return { action: 'allow' }
    }

    openExternalNavigation(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (isTrustedNavigation(url, allowedOrigin)) {
      return
    }

    event.preventDefault()
    openExternalNavigation(url)
  })

  window.loadURL(appUrl)
}

function isTrustedNavigation(url, allowedOrigin) {
  try {
    return new URL(url).origin === allowedOrigin
  } catch {
    return false
  }
}

function openExternalNavigation(url) {
  try {
    const target = new URL(url)
    if (target.protocol === 'http:' || target.protocol === 'https:') {
      void shell.openExternal(target.toString())
    }
  } catch {
    // Ignore malformed renderer-provided URLs.
  }
}

async function startDesktopServer() {
  const distDir = path.resolve(__dirname, '..', 'dist')
  desktopServer = http.createServer(async (request, response) => {
    try {
      if (isApiProxyRequestUrl(request.url)) {
        await proxyApiRequest(request, response)
        return
      }

      await serveStaticFile(distDir, request, response)
    } catch (error) {
      response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(
        error instanceof Error ? error.message : 'Desktop server error',
      )
    }
  })

  await new Promise((resolve) => {
    desktopServer.listen(0, '127.0.0.1', resolve)
  })

  const address = desktopServer.address()
  if (!address || typeof address === 'string') {
    throw new Error('Desktop server did not bind to a TCP port')
  }

  return `${loopbackHttpProtocol}://127.0.0.1:${address.port}`
}

async function proxyApiRequest(request, response) {
  const target = resolveBackendProxyRequest(request.url, backendBaseUrl)
  const headers = copyProxyHeaders(request.headers)
  for (const [name, value] of Object.entries(
    backendRuntime?.requestHeaders() ?? {},
  )) {
    headers.set(name, value)
  }
  const cookieHeader = currentProxyCookieHeader()
  if (cookieHeader) {
    headers.set('cookie', cookieHeader)
  }

  const backendResponse = await sendBackendProxyRequest(target, {
    body:
      request.method === 'GET' || request.method === 'HEAD'
        ? undefined
        : await readRequestBody(request),
    headers,
    method: request.method,
    redirect: 'manual',
  })

  storeCookies(backendResponse.headers)
  response.writeHead(
    backendResponse.status,
    backendResponse.statusText,
    responseHeaders(backendResponse.headers),
  )
  response.end(backendResponse.body)
}

function sendBackendProxyRequest(target, requestOptions) {
  return new Promise((resolve, reject) => {
    const transport = target.protocol === 'https:' ? https : http
    const backendRequest = transport.request(
      {
        headers: Object.fromEntries(requestOptions.headers.entries()),
        hostname: target.hostname,
        method: requestOptions.method,
        path: target.path,
        port: target.port,
        protocol: target.protocol,
      },
      (backendResponse) => {
        const chunks = []
        backendResponse.on('error', reject)
        backendResponse.on('data', (chunk) => {
          chunks.push(Buffer.from(chunk))
        })
        backendResponse.on('end', () => {
          resolve({
            body: Buffer.concat(chunks),
            headers: headersFromRawHeaders(backendResponse.rawHeaders),
            status: backendResponse.statusCode ?? 502,
            statusText: backendResponse.statusMessage ?? 'Bad Gateway',
          })
        })
      },
    )
    backendRequest.on('error', reject)
    if (requestOptions.body) {
      backendRequest.write(requestOptions.body)
    }
    backendRequest.end()
  })
}

function headersFromRawHeaders(rawHeaders) {
  const headers = new Headers()
  for (let index = 0; index < rawHeaders.length; index += 2) {
    headers.append(rawHeaders[index], rawHeaders[index + 1])
  }

  return headers
}

async function fetchExportContent(download, webContents) {
  const targetUrl = new URL(download.endpoint, backendBaseUrl)
  const headers = new Headers({
    accept: download.accept,
    ...backendRuntime?.requestHeaders(),
  })
  const cookieHeader = await currentExportCookieHeader(webContents)
  if (cookieHeader) {
    headers.set('cookie', cookieHeader)
  }

  const backendResponse = await fetch(targetUrl, {
    headers,
    redirect: 'manual',
  })

  storeCookies(backendResponse.headers)
  if (!backendResponse.ok) {
    throw new Error(await exportFailureMessage(backendResponse))
  }

  return Buffer.from(await backendResponse.arrayBuffer())
}

async function validateLocalInspectAccess(webContents, request) {
  // Import rows have no catalog file yet; reading tags is allowed for files
  // the user picked in a folder scan.
  if (
    !request?.localAudioFileId &&
    (await importScanAccess.isTrustedFilePath(request?.path))
  ) {
    return
  }

  const trustedFile = await fetchTrustedLocalAudioFile(
    webContents,
    request?.localAudioFileId,
  )
  const requestedPath = normalizedAbsolutePath(request?.path)
  if (!requestedPath || !samePath(requestedPath, trustedFile.path)) {
    throw new Error('Local edit is not allowed for this file.')
  }
}

async function validateLocalEditAccess(webContents, request) {
  const requestedFiles = Array.isArray(request?.files) ? request.files : []
  if (requestedFiles.length === 0) {
    return
  }

  const trustedFiles = new Map()
  for (const file of requestedFiles) {
    const trustedFile = await fetchTrustedLocalAudioFile(
      webContents,
      file?.localAudioFileId,
    )
    trustedFiles.set(trustedFile.localAudioFileId, trustedFile)
  }

  const allowedRoot = localEditAllowedRoot(
    [...trustedFiles.values()].map((file) => file.path),
  )
  if (!allowedRoot) {
    throw new Error('Local edit scope could not be verified.')
  }

  for (const file of requestedFiles) {
    const trustedFile = trustedFiles.get(file?.localAudioFileId)
    const currentPath = normalizedAbsolutePath(file?.currentPath)
    const targetPath = normalizedAbsolutePath(file?.targetPath)
    if (
      !trustedFile ||
      !currentPath ||
      !targetPath ||
      !samePath(currentPath, trustedFile.path) ||
      !isPathInOrAt(allowedRoot, targetPath)
    ) {
      throw new Error('Local edit is not allowed for this file.')
    }
  }
}

async function fetchTrustedLocalAudioFile(webContents, localAudioFileId) {
  return withPlaylistLookupDeadline(async (signal) => {
    if (
      typeof localAudioFileId !== 'string' ||
      localAudioFileId.trim().length === 0
    ) {
      throw new Error('Local edit local audio file is required.')
    }

    const targetUrl = new URL(
      `/api/local-audio-files/${encodeURIComponent(localAudioFileId)}`,
      backendBaseUrl,
    )
    const headers = new Headers({
      accept: 'application/json',
      ...backendRuntime?.requestHeaders(),
    })
    const cookieHeader = await currentExportCookieHeader(webContents)
    if (cookieHeader) {
      headers.set('cookie', cookieHeader)
    }

    signal.throwIfAborted()
    const backendResponse = await fetch(targetUrl, {
      headers,
      redirect: 'manual',
      signal,
    })

    storeCookies(backendResponse.headers)
    if (!backendResponse.ok) {
      throw new Error('Local edit local audio file could not be verified.')
    }

    const localAudioFile = await backendResponse.json()
    const trustedPath = normalizedAbsolutePath(localAudioFile?.path)
    if (!trustedPath) {
      throw new Error('Local edit local audio file has no verified file path.')
    }

    return { localAudioFileId, path: trustedPath }
  })
}

function localEditAllowedRoot(currentPaths) {
  const currentRoot = commonDirectory(
    currentPaths.map((item) => path.dirname(item)),
  )
  if (!currentRoot) {
    return null
  }

  const allowedRoot = path.dirname(currentRoot)
  return allowedRoot === currentRoot ? null : allowedRoot
}

function commonDirectory(paths) {
  if (paths.length === 0) {
    return null
  }

  const resolvedPaths = paths.map((item) => path.resolve(item))
  let commonPath = resolvedPaths[0]
  while (
    !resolvedPaths.every(
      (item) =>
        item === commonPath || item.startsWith(`${commonPath}${path.sep}`),
    )
  ) {
    const parent = path.dirname(commonPath)
    if (parent === commonPath) {
      return commonPath
    }
    commonPath = parent
  }

  return commonPath
}

function normalizedAbsolutePath(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value)) {
    return null
  }

  return path.normalize(value)
}

function samePath(left, right) {
  return path.normalize(left) === path.normalize(right)
}

function isPathInOrAt(root, filePath) {
  const relative = path.relative(root, filePath)
  return (
    relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
  )
}

async function exportFailureMessage(response) {
  const fallback = `Export failed with status ${response.status}.`
  const text = await response.text()
  if (!text) {
    return fallback
  }

  try {
    const body = JSON.parse(text)
    if (typeof body.detail === 'string') {
      return body.detail
    }
    if (typeof body.error === 'string') {
      return body.error
    }
    if (typeof body.title === 'string') {
      return body.title
    }
  } catch {
    // Non-JSON backend errors should not leak raw response bodies into UI.
  }

  return fallback
}

async function currentExportCookieHeader(webContents) {
  const cookies = new Map(cookieJar)
  const rendererUrl = rendererCookieUrl(webContents)
  if (rendererUrl) {
    for (const cookie of await webContents.session.cookies.get({
      url: rendererUrl,
    })) {
      cookies.set(cookie.name, `${cookie.name}=${cookie.value}`)
    }
  }

  return [...cookies.values()].join('; ')
}

function rendererCookieUrl(webContents) {
  try {
    const currentUrl = webContents.getURL()
    if (currentUrl) {
      return new URL('/', currentUrl).toString()
    }
  } catch {
    return null
  }

  return null
}

function copyProxyHeaders(headers) {
  const copied = new Headers()
  for (const [name, value] of Object.entries(headers)) {
    if (!value || ['host', 'connection', 'content-length'].includes(name)) {
      continue
    }

    copied.set(name, Array.isArray(value) ? value.join(', ') : value)
  }

  return copied
}

function responseHeaders(headers) {
  const copied = {}
  headers.forEach((value, key) => {
    if (!strippedProxyResponseHeaders.has(key.toLowerCase())) {
      copied[key] = value
    }
  })
  return copied
}

function currentProxyCookieHeader() {
  return [...cookieJar.values()].join('; ')
}

function storeCookies(headers) {
  const setCookies =
    typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : splitSetCookie(headers.get('set-cookie'))

  for (const cookie of setCookies) {
    const pair = cookie.split(';', 1)[0]
    const separatorIndex = pair.indexOf('=')
    if (separatorIndex <= 0) {
      continue
    }

    cookieJar.set(pair.slice(0, separatorIndex), pair)
  }
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
    request.on('end', () => resolve(Buffer.concat(chunks)))
    request.on('error', reject)
  })
}

async function serveStaticFile(distDir, request, response) {
  const requestUrl = new URL(request.url ?? '/', staticRequestBaseUrl)
  const requestedPath =
    requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname
  const candidate = safeStaticCandidate(distDir, requestedPath)
  const filePath = candidate ? await existingFile(candidate) : null
  const finalPath = filePath ?? path.join(distDir, 'index.html')

  response.writeHead(200, { 'content-type': contentType(finalPath) })
  response.end(await fsp.readFile(finalPath))
}

function safeStaticCandidate(distDir, requestedPath) {
  let decodedPath
  try {
    decodedPath = decodeURIComponent(requestedPath)
  } catch {
    return null
  }

  const candidate = path.normalize(path.join(distDir, decodedPath))
  const relative = path.relative(distDir, candidate)
  return relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
    ? candidate
    : null
}

async function existingFile(filePath) {
  try {
    const stat = await fsp.stat(filePath)
    return stat.isFile() ? filePath : null
  } catch {
    return null
  }
}

function contentType(filePath) {
  switch (path.extname(filePath).toLowerCase()) {
    case '.html':
      return 'text/html; charset=utf-8'
    case '.js':
      return 'text/javascript; charset=utf-8'
    case '.css':
      return 'text/css; charset=utf-8'
    case '.svg':
      return 'image/svg+xml'
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    default:
      return 'application/octet-stream'
  }
}

async function fetchDiscoverBackend(webContents, endpoint, { signal, body }) {
  const headers = new Headers({
    accept: 'application/json',
    'content-type': 'application/json',
    ...backendRuntime?.requestHeaders(),
  })
  const cookie = await currentExportCookieHeader(webContents)
  if (cookie) headers.set('cookie', cookie)
  const response = await fetch(new URL(endpoint, backendBaseUrl), {
    method: body ? 'POST' : 'GET',
    headers,
    signal,
    redirect: 'error',
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (!response.ok)
    throw new Error(
      'Catalog verification failed. Check the Discogs connection and try again.',
    )
  return await readBoundedJson(
    response,
    262144,
    'Catalog verification response exceeded the size limit',
  )
}

async function fetchPlaylistExportTrack(webContents, trackId) {
  return withPlaylistLookupDeadline(async (signal) => {
    const targetUrl = new URL(
      `/api/tracks/${encodeURIComponent(trackId)}`,
      backendBaseUrl,
    )
    const headers = new Headers({
      accept: 'application/json',
      ...backendRuntime?.requestHeaders(),
    })
    const cookieHeader = await currentExportCookieHeader(webContents)
    if (cookieHeader) headers.set('cookie', cookieHeader)
    signal.throwIfAborted()
    const response = await fetch(targetUrl, {
      headers,
      redirect: 'manual',
      signal,
    })
    storeCookies(response.headers)
    if (!response.ok) throw new Error('Track file links could not be verified.')
    return response.json()
  })
}

async function loadPlaylistSuggestionCatalogForSender(sender, { signal }) {
  const cookie = await currentExportCookieHeader(sender)
  const backend = async (webContents, endpoint, { signal: requestSignal }) => {
    if ((await currentExportCookieHeader(webContents)) !== cookie)
      throw new Error('Playlist catalog session changed. Please try again.')
    if (
      !/^\/api\/(tracks|releases|ratings|rating-criteria)(\?|$)/.test(endpoint)
    )
      throw new Error('Playlist catalog route is invalid.')
    const headers = new Headers({
      accept: 'application/json',
      ...backendRuntime?.requestHeaders(),
    })
    if (cookie) headers.set('cookie', cookie)
    const response = await fetch(new URL(endpoint, backendBaseUrl), {
      headers,
      signal: requestSignal,
      redirect: 'error',
    })
    if (!response.ok)
      throw new Error('Playlist catalog could not be loaded. Please try again.')
    return readBoundedJson(
      response,
      2 * 1024 * 1024,
      'Playlist catalog page exceeded the size limit.',
    )
  }
  const result = await createPlaylistSuggestionCatalog({ backend })(sender, {
    signal,
  })
  if ((await currentExportCookieHeader(sender)) !== cookie)
    throw new Error('Playlist catalog session changed. Please try again.')
  return result
}
