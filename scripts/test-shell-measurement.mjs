import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkMeasurement } from './shell-measurement.js'
import { runtimeTargets, inspectRuntime } from './runtime-inventory.js'

const root = fileURLToPath(new URL('../', import.meta.url))
for (const target of runtimeTargets({ family: 'shell' }).filter(x => x.type === 'gzip')) {
  test('measure archived ' + target.id + ' with verified bytes and a matching guest transcript', () => {
    const raw = readFileSync(root + target.path, 'utf8')
    const manifest = JSON.parse(raw)
    const current = inspectRuntime(root, target, { verifyBytes: true })
    assert(current.version)
    if (!manifest.provenance) return
    const row = JSON.parse(readFileSync(root + target.path.replace('manifest.json', 'version-evidence.json')))
    const check = changes => checkMeasurement({ ...row, ...changes }, manifest, raw)
    assert.equal(check({}), current.version)
    for (const bad of [{ sha256: 'f'.repeat(64) }, { command: 'echo OK' }, { stdout: 'host\nOK' }, { manifestSha256: '' }]) {
      assert.throws(() => check(bad))
    }
  })
}
