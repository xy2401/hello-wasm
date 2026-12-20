import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { inspectRuntime, runtimeTargets } from './runtime-inventory.js'
import { commands, checkMeasurement } from './shell-measurement.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_ROOT || root, 'package.json'))('playwright')
const base = new URL(process.env.RUNTIME_URL || 'http://127.0.0.1:24044/')
assert.equal(base.hostname, '127.0.0.1')
const selected = process.argv.slice(2)
assert(selected.length && selected.every(name => Object.hasOwn(commands, name)), 'Select base, multi or powershell')

// Execute the actual archived c2w bytes, without a replacement container or a host shell.
async function measure({ dir, manifest, command, isPwsh }) {
  const bytes = new Uint8Array(manifest.totalRawSize)
  let offset = 0
  for (const part of manifest.chunks) {
    const response = await fetch(dir + part.filename)
    if (!response.ok) throw new Error(part.filename)
    const raw = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    if (raw.byteLength !== part.rawSize) throw new Error('Wrong chunk size')
    bytes.set(new Uint8Array(raw), offset)
    offset += part.rawSize
  }
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const sha256 = [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('')
  if (sha256 !== manifest.provenance.wasmSha256 || !WebAssembly.validate(bytes)) throw new Error('Wrong WASM')
  const { master, slave } = window.openpty()
  const attrs = slave.ioctl('TCGETS')
  slave.ioctl('TCSETS', new window.Termios(attrs.iflag & ~(32 | 64 | 128 | 256 | 1024),
    attrs.oflag & ~1, attrs.cflag, attrs.lflag & ~(2 | 64 | 8 | 16 | 32768), attrs.cc))
  let input, output = '', failure = '', started = false
  const decoder = new TextDecoder()
  const sub = { dispose() {} }
  master.activate({
    write(data, done) {
      output += typeof data === 'string' ? data : decoder.decode(new Uint8Array(data), { stream: true })
      if (done) done()
    },
    onData(fn) { input = fn; return sub }, onBinary: () => sub,
    onResize(fn) { fn({ cols: 240, rows: 30 }); return sub },
  })
  const worker = new Worker('/runtime/engine/worker.js')
  const begin = performance.now()
  worker.addEventListener('error', e => { failure = e.message })
  worker.addEventListener('message', ({ data }) => {
    if (data.type === 'runtime-started') started = true
    if (data.type === 'runtime-error') failure = data.message
  })
  worker.postMessage({ type: 'init', wasmBuffer: bytes.buffer }, [bytes.buffer])
  new window.TtyServer(slave).start(worker)
  const clean = () => output.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g, '').replaceAll('\r', '')
  let sent = false
  try {
    while (performance.now() - begin < (isPwsh ? 480_000 : 120_000)) {
      await new Promise(resolve => setTimeout(resolve, 250))
      const text = clean()
      if (started && !isPwsh && !sent && /[#$]\s*$/.test(text)) {
        input(command + '\r')
        sent = true
      }
      const result = text.match(/\nC2W_BEGIN\n([\s\S]+?)\nC2W_END\n/)
      if ((sent || isPwsh) && result) return { sha256, stdout: result[1].trim(), durationMs: Math.round(performance.now() - begin) }
      if (failure) throw new Error(failure + ' ' + text.slice(-900))
    }
    throw new Error('No completed terminal response: ' + clean().slice(-700))
  } finally { worker.terminate(); master.dispose() }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  for (const name of selected) {
    const target = runtimeTargets({ family: 'shell', shell: [name] })[0]
    const path = resolve(root, target.path)
    const source = readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
    const manifest = JSON.parse(source)
    inspectRuntime(root, target, { verifyBytes: true })
    const page = await browser.newPage()
    await page.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort())
    page.on('console', msg => { if (msg.text().startsWith('Guest ready')) console.log(msg.text()) })
    try {
      await page.goto(base.href, { waitUntil: 'domcontentloaded' })
      await page.addScriptTag({ url: '/runtime/engine/xterm-pty.js' })
      const command = commands[name]
      // Bochs + PSReadLine can lose keystrokes. Supply the command as WASI argv
      // to the archived executable. Only this page's launcher receives these args.
      if (name === 'powershell') {
        await page.route('**/runtime/engine/worker.js', async route => {
          const response = await route.fetch()
          const worker = await response.text()
          const entry = "var args = ['arg0'];"
          assert(worker.includes(entry))
          const argv = ['arg0', '--entrypoint=/usr/bin/pwsh', '--', '-NoLogo', '-NonInteractive', '-NoProfile', '-Command', command]
          await route.fulfill({ response, body: worker.replace(entry, () => 'var args = ' + JSON.stringify(argv) + ';') })
        })
      }
      const result = await page.evaluate(measure, {
        dir: '/' + target.path.slice('docs/public/'.length, -'manifest.json'.length), manifest, command, isPwsh: name === 'powershell',
      })
      const record = { schemaVersion: 1, runtimeId: target.id, source: 'browser-c2w',
        browser: 'Chromium ' + browser.version(), capturedAt: new Date().toISOString(),
        manifestSha256: createHash('sha256').update(source).digest('hex'), command, ...result }
      console.log(JSON.stringify(record))
      checkMeasurement(record, manifest, source)
      writeFileSync(resolve(dirname(path), 'version-evidence.json'), JSON.stringify(record, null, 2) + '\n')
    } finally { await page.close() }
  }
} finally { await browser.close() }
