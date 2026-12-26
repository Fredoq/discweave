// @vitest-environment node

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createBackendLog } = require('./backend-log.cjs')

describe('desktop backend log', () => {
  let root
  let logPath

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'discweave-log-'))
    logPath = path.join(root, 'backend.log')
  })

  afterEach(() => {
    fs.rmSync(root, { force: true, recursive: true })
  })

  it('appends to the log left by the previous launch', () => {
    fs.writeFileSync(logPath, 'old\n')

    createBackendLog(logPath, 100).write('new\n')

    expect(fs.readFileSync(logPath, 'utf8')).toBe('old\nnew\n')
    expect(fs.existsSync(`${logPath}.1`)).toBe(false)
  })

  it('keeps one previous file and never exceeds the limit', () => {
    const log = createBackendLog(logPath, 10)

    for (const line of ['line-1\n', 'line-2\n', 'line-3\n']) {
      log.write(Buffer.from(line))
    }

    expect(fs.readFileSync(logPath, 'utf8')).toBe('line-3\n')
    expect(fs.readFileSync(`${logPath}.1`, 'utf8')).toBe('line-2\n')
    expect(fs.readdirSync(root)).toHaveLength(2)
  })

  it('shrinks an oversized existing log to its tail', () => {
    fs.writeFileSync(logPath, `${'x'.repeat(1000)}recent-end`)

    createBackendLog(logPath, 10)

    expect(fs.readFileSync(logPath, 'utf8')).toBe('recent-end')
  })

  it('does not throw when the log cannot be written', () => {
    const log = createBackendLog(path.join(root, 'missing', 'backend.log'))

    expect(() => log.write('line\n')).not.toThrow()
  })
})
