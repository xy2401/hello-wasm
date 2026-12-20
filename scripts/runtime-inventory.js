import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { checkMeasurement } from './shell-measurement.js'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'

export const langTargets = ['jvm', 'node', 'python', 'cpp', 'go', 'rust', 'php', 'ruby']
export const shellTargets = { base: 'riscv64', multi: 'riscv64', powershell: 'amd64' }
const v86Files = ['v86.wasm', 'buildroot-bzimage68.bin', 'seabios.bin', 'vgabios.bin']

// Require every published target unless a build explicitly selects a subset.
export function runtimeTargets({ family = 'all', lang, shell } = {}) {
  assert(['all', 'lang', 'shell'].includes(family), 'family 必须是 all、lang 或 shell')
  const targets = []
  function add(id, arch, type = 'gzip') {
    const directory = type === 'v86' ? id : `${id}/${arch}`
    targets.push({ id, arch, type, path: `docs/public/runtime/${directory}/manifest.json` })
  }
  if (family !== 'shell') {
    const names = lang ?? langTargets
    assert(names.length, '必须至少指定一个语言运行时')
    for (const name of new Set(names)) {
      assert(langTargets.includes(name), `未知语言运行时 ${name}`)
      add(`lang/${name}`, 'riscv64')
    }
  }
  if (family !== 'lang') {
    const names = shell ?? Object.keys(shellTargets)
    assert(names.length, '必须至少指定一个 Shell 运行时')
    for (const name of new Set(names)) {
      assert(Object.hasOwn(shellTargets, name), `未知 Shell 运行时 ${name}`)
      add(`shell/${name}`, shellTargets[name])
    }
    add('shell/v86', 'x86', 'v86')
  }
  return targets
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const maxRaw = 10 * 1024 * 1024
const maxFile = 24 * 1024 * 1024

// The workspace report reads only JSON and file sizes. CI additionally verifies
// each artifact's bytes and the full uncompressed stream in manifest order.
export function inspectRuntime(root, target, { verifyBytes = false } = {}) {
  const manifestPath = join(root, target.path)
  const source = readFileSync(manifestPath, 'utf8')
  const manifest = JSON.parse(source)
  assert(manifest.schemaVersion === 1 && manifest.runtimeId === target.id, '清单版本或运行时 ID 不正确')
  assert(manifest.targetArch === target.arch, `架构应为 ${target.arch}`)
  assert(typeof manifest.runtimeVersion === 'string' && manifest.runtimeVersion.trim(), '清单缺少版本说明')
  let version = manifest.runtimeVersion.includes('未记录实际工具版本') ? null : manifest.runtimeVersion
  const measurement = join(dirname(manifestPath), 'version-evidence.json')
  if (!version && target.type === 'gzip' && target.id.startsWith('shell/') && existsSync(measurement)) {
    version = checkMeasurement(JSON.parse(readFileSync(measurement, 'utf8')), manifest, source)
  }
  let bytes = 0
  function checkFile(name, size, sha256) {
    const file = join(dirname(manifestPath), name)
    assert(Number.isSafeInteger(size) && size > 0 && size <= maxFile, `${name} 文件体积无效`)
    assert(typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256), `${name} SHA-256 格式无效`)
    const stats = statSync(file, { throwIfNoEntry: false })
    assert(stats?.isFile() && stats.size === size, `${name} 文件缺失或体积不符`)
    bytes += size
    if (!verifyBytes) return
    const buffer = readFileSync(file)
    assert(digest(buffer) === sha256, `${name} SHA-256 不一致`)
    return buffer
  }

  if (target.type === 'v86') {
    assert.deepEqual(Object.keys(manifest.files).sort(), [...v86Files].sort(), 'v86 文件目录不符')
    for (const name of v86Files) {
      const { sizeBytes, sha256 } = manifest.files[name]
      checkFile(name, sizeBytes, sha256)
    }
    assert(manifest.totalBytes === bytes, 'v86 总大小不符')
    return { version, files: v86Files.length, bytes }
  }

  const systemVersion = target.id.startsWith('lang/') ? 'Alpine Linux 3.23' : 'Alpine Linux 3.22'
  assert(manifest.systemVersion === systemVersion && manifest.container2wasmVersion === '0.8.4', '系统或构建器版本错误')
  assert(Number.isFinite(Date.parse(manifest.createdAt)), '构建时间无效')
  assert(Array.isArray(manifest.chunks) && manifest.chunks.length, '清单没有分片')
  const hash = verifyBytes ? createHash('sha256') : null
  let rawBytes = 0
  const prefix = manifest.chunks[0].filename.match(/^runtime-[a-f0-9]{12}-part-/)?.[0]
  assert(prefix, '分片缺少运行时摘要前缀')
  for (const [index, chunk] of manifest.chunks.entries()) {
    const { filename, rawSize, compressedSize, sha256 } = chunk
    assert(filename === `${prefix}${String(index).padStart(2, '0')}.gz`, `第 ${index + 1} 个分片名称或顺序有误`)
    assert(Number.isInteger(rawSize) && rawSize > 0 && rawSize <= maxRaw, `${filename} 原始体积无效`)
    const compressed = checkFile(filename, compressedSize, sha256)
    if (hash) {
      const raw = gunzipSync(compressed, { maxOutputLength: maxRaw })
      assert(raw.length === rawSize, `${filename} 解压体积不符`)
      hash.update(raw)
    }
    rawBytes += rawSize
  }
  assert(rawBytes === manifest.totalRawSize, '分片原始大小之和与清单不符')
  if (hash) {
    const full = hash.digest('hex')
    assert(prefix === `runtime-${full.slice(0, 12)}-part-`, '分片名称与完整 WASM 摘要不符')
    if (manifest.provenance) assert(manifest.provenance.wasmSha256 === full, '完整 WASM 与来源记录不符')
  }
  return { version, files: manifest.chunks.length, bytes, rawBytes }
}
