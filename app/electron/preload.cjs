const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('discweaveDesktop', {
  isDesktop: true,
  discover: {
    status: () => ipcRenderer.invoke('discweave:discover:status'),
    save: (request) => ipcRenderer.invoke('discweave:discover:save', request),
    remove: (request) =>
      ipcRenderer.invoke('discweave:discover:remove', request),
    test: () => ipcRenderer.invoke('discweave:discover:test'),
    generate: (request) =>
      ipcRenderer.invoke('discweave:discover:generate', request),
    cancel: () => ipcRenderer.invoke('discweave:discover:cancel'),
    onProgress: (listener) => {
      const handler = (_event, progress) => listener(progress)
      ipcRenderer.on('discweave:discover:progress', handler)
      return () =>
        ipcRenderer.removeListener('discweave:discover:progress', handler)
    },
  },
  backend: {
    status: () => ipcRenderer.invoke('discweave:backend:status'),
  },
  updates: {
    check: () => ipcRenderer.invoke('discweave:updates:check'),
    dismiss: (version) =>
      ipcRenderer.invoke('discweave:updates:dismiss', version),
  },
  playlistSuggestions: {
    status: () => ipcRenderer.invoke('discweave:playlist-suggestions:status'),
    generate: (request) =>
      ipcRenderer.invoke('discweave:playlist-suggestions:generate', request),
    cancel: () => ipcRenderer.invoke('discweave:playlist-suggestions:cancel'),
  },
  playlists: {
    inspect: (request) =>
      ipcRenderer.invoke('discweave:playlists:inspect', request),
    export: (request) =>
      ipcRenderer.invoke('discweave:playlists:export', request),
  },
  exports: {
    download: (format) =>
      ipcRenderer.invoke('discweave:exports:download', format),
  },
  imports: {
    pickAndScan: (options) =>
      ipcRenderer.invoke('discweave:imports:pick-and-scan', options),
    rescanSource: (sourceRoot, options) =>
      ipcRenderer.invoke(
        'discweave:imports:rescan-source',
        sourceRoot,
        options,
      ),
    openFile: (request) =>
      ipcRenderer.invoke('discweave:imports:open-file', request),
    planReleaseTrash: (request) =>
      ipcRenderer.invoke('discweave:imports:plan-release-trash', request),
    trashRelease: (request) =>
      ipcRenderer.invoke('discweave:imports:trash-release', request),
    planLooseFileTrash: (request) =>
      ipcRenderer.invoke('discweave:imports:plan-loose-file-trash', request),
    trashLooseFiles: (request) =>
      ipcRenderer.invoke('discweave:imports:trash-loose-files', request),
    watch: {
      list: () => ipcRenderer.invoke('discweave:imports:watch:list'),
      add: (request) =>
        ipcRenderer.invoke('discweave:imports:watch:add', request),
      remove: (sourceRoot) =>
        ipcRenderer.invoke('discweave:imports:watch:remove', sourceRoot),
      update: (sourceRoot, patch) =>
        ipcRenderer.invoke('discweave:imports:watch:update', sourceRoot, patch),
      snapshot: (sourceRoot) =>
        ipcRenderer.invoke('discweave:imports:watch:snapshot', sourceRoot),
      scanFiles: (sourceRoot, filePaths) =>
        ipcRenderer.invoke(
          'discweave:imports:watch:scan-files',
          sourceRoot,
          filePaths,
        ),
      onChanged: (listener) => {
        const handler = (_event, sourceRoot) => listener(sourceRoot)
        ipcRenderer.on('discweave:imports:watch:changed', handler)
        return () =>
          ipcRenderer.removeListener('discweave:imports:watch:changed', handler)
      },
    },
  },
  localEdits: {
    inspect: (request) =>
      ipcRenderer.invoke('discweave:local-edits:inspect', request),
    preview: (request) =>
      ipcRenderer.invoke('discweave:local-edits:preview', request),
    apply: (request) =>
      ipcRenderer.invoke('discweave:local-edits:apply', request),
  },
  localFiles: {
    open: (request) =>
      ipcRenderer.invoke('discweave:local-files:open', request),
  },
})
