const fs = require('node:fs')

const defaultMaxBytes = 5 * 1024 * 1024

/**
 * Appends to a log file that keeps at most two generations on disk:
 * `<filePath>` and `<filePath>.1`, each capped at `maxBytes`.
 *
 * Logging is best effort: a full disk or a missing directory must not take the
 * desktop app down, so write failures are dropped.
 */
function createBackendLog(filePath, maxBytes = defaultMaxBytes) {
  const previousPath = `${filePath}.1`
  let size = 0

  bestEffort(() => {
    trimToTail(previousPath, maxBytes)
    trimToTail(filePath, maxBytes)
    size = fileSize(filePath)
  })

  return {
    write(data) {
      bestEffort(() => {
        const chunk = Buffer.from(data).subarray(-maxBytes)
        if (size > 0 && size + chunk.length > maxBytes) {
          fs.renameSync(filePath, previousPath)
          size = 0
        }

        fs.appendFileSync(filePath, chunk)
        size += chunk.length
      })
    },
  }
}

// Earlier versions wrote without a limit, so an existing log can be many
// gigabytes. Only its tail is read; the file is shrunk in place.
function trimToTail(filePath, maxBytes) {
  const size = fileSize(filePath)
  if (size <= maxBytes) {
    return
  }

  const tail = Buffer.alloc(maxBytes)
  const descriptor = fs.openSync(filePath, 'r+')
  try {
    const length = fs.readSync(descriptor, tail, 0, maxBytes, size - maxBytes)
    fs.ftruncateSync(descriptor, 0)
    fs.writeSync(descriptor, tail, 0, length, 0)
  } finally {
    fs.closeSync(descriptor)
  }
}

function fileSize(filePath) {
  return fs.statSync(filePath, { throwIfNoEntry: false })?.size ?? 0
}

function bestEffort(action) {
  try {
    action()
  } catch {
    // See createBackendLog: losing log lines is preferable to crashing.
  }
}

module.exports = { createBackendLog }
