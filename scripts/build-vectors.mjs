import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const assets = new URL('docs/public/experiments/vector/', root)
const check = process.argv.includes('--check')
function compile(source) {
  const dir = mkdtempSync(join(tmpdir(), 'hello-wasm-vectors-'))
  const output = join(dir, 'module.wasm')
  try {
    execFileSync('wat2wasm', [fileURLToPath(source), '-o', output])
    return readFileSync(output)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (!check) mkdirSync(assets, { recursive: true })
for (const name of ['metrics', 'simd']) {
  const source = new URL('demos/vector/' + name + '.wat', root)
  const target = new URL(name + '.wasm', assets)
  const bytes = compile(source)
  assert(WebAssembly.validate(bytes), 'Invalid module: ' + name)
  if (check) assert.deepEqual(readFileSync(target), bytes, 'Rebuild ' + name)
  else writeFileSync(target, bytes)
  console.log(name, bytes.length, 'bytes', check ? 'verified' : 'compiled')
}
