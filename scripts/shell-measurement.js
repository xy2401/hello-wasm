import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const start = "printf '\\nC2W_BEGIN\\n'; uname -m; busybox | head -n 1"
const end = "; printf 'C2W_END\\n'"
export const commands = {
  base: start + end,
  multi: start + '; bash --version | head -n 1; zsh --version; fish --version; python3 --version' + end,
  powershell: "echo '';echo C2W_BEGIN;uname -m;'PowerShell '+$PSVersionTable.PSVersion;echo C2W_END",
}

export function checkMeasurement(record, manifest, source) {
  const name = manifest.runtimeId.split('/')[1]
  assert.equal(record.schemaVersion, 1)
  assert.equal(record.runtimeId, manifest.runtimeId)
  assert.equal(record.source, 'browser-c2w')
  assert.match(record.browser, /^Chromium \d+\.\d+/)
  assert(Number.isFinite(Date.parse(record.capturedAt)) && Number.isSafeInteger(record.durationMs) && record.durationMs > 0)
  assert.equal(record.manifestSha256, createHash('sha256').update(source.replaceAll('\r\n', '\n')).digest('hex'))
  assert.equal(record.sha256, manifest.provenance.wasmSha256)
  assert.equal(record.command, commands[name])
  // Bochs emits DECKPAM/DECKPNM when PowerShell switches keypad mode.
  const [arch, ...results] = record.stdout.replace(/\x1b[=>]/g, '').split('\n')
  assert.equal(arch, name === 'powershell' ? 'x86_64' : 'riscv64')
  const busybox = /^BusyBox v(\d+\.\d+\.\d+)/
  const checks = name === 'powershell' ? [/^PowerShell (\d+\.\d+\.\d+)$/]
    : name === 'multi' ? [busybox, /^GNU bash, version (\d+\.\d+\.\d+)/, /^zsh (\d+\.\d+)/, /^fish, version (\d+\.\d+\.\d+)/, /^Python (\d+\.\d+\.\d+)$/] : [busybox]
  assert.equal(results.length, checks.length)
  checks.forEach((pattern, i) => assert.match(results[i], pattern))
  return results.map(line => line.split(' (')[0]).join(' / ')
}
