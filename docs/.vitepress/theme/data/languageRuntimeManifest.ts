interface RuntimeChunk {
  filename: string
  rawSize: number
  compressedSize: number
  sha256: string
}

export interface RuntimeManifest {
  schemaVersion: 1
  runtimeId: string
  targetArch: 'riscv64'
  runtimeVersion: string
  systemVersion: string
  container2wasmVersion: string
  createdAt: string
  totalRawSize: number
  chunks: RuntimeChunk[]
}

// Hello WASM 的 Lang 清单在展示体积和启动下载时遵循同一份约定。
export function parseRuntimeManifest(data: unknown, assetId: string): RuntimeManifest {
  const manifest = data as RuntimeManifest
  if (manifest?.schemaVersion !== 1) throw new Error(`运行时清单版本不受支持：${manifest?.schemaVersion}`)
  if (manifest.runtimeId !== `lang/${assetId}`) throw new Error(`运行时目录不匹配：${manifest.runtimeId}`)
  if (manifest.targetArch !== 'riscv64') throw new Error(`运行时架构必须是 RISC-V 64，收到 ${manifest.targetArch}。`)
  if (![manifest.runtimeVersion, manifest.systemVersion, manifest.container2wasmVersion, manifest.createdAt]
    .every(value => typeof value === 'string' && value.trim())) throw new Error('运行时清单缺少版本或构建时间。')
  if (!Array.isArray(manifest.chunks) || !manifest.chunks.length) throw new Error('运行时清单缺少分片。')
  let total = 0
  for (const chunk of manifest.chunks) {
    if (typeof chunk?.filename !== 'string' || !/^runtime-[a-f0-9]{12}-part-\d{2,}\.gz$/.test(chunk.filename)
      || typeof chunk.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(chunk.sha256)
      || !Number.isInteger(chunk.compressedSize) || chunk.compressedSize <= 0 || chunk.compressedSize > 24 * 1024 * 1024
      || !Number.isInteger(chunk.rawSize) || chunk.rawSize <= 0 || chunk.rawSize > 10 * 1024 * 1024) {
      throw new Error('运行时清单的分片名称、SHA-256 或体积无效。')
    }
    total += chunk.rawSize
  }
  if (total !== manifest.totalRawSize) throw new Error('运行时清单的分片体积与总量不一致。')
  return manifest
}

export async function decodeRuntimeChunk(buffer: ArrayBuffer, chunk: RuntimeChunk): Promise<ArrayBuffer> {
  if (buffer.byteLength !== chunk.compressedSize) throw new Error(`分片 ${chunk.filename} 压缩体积与清单不一致。`)
  const bytes = new Uint8Array(buffer)
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('分片不是预期的 gzip 数据，请检查响应头和缓存。')
  if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持 gzip 流式解压。')
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (actual !== chunk.sha256) throw new Error('运行时分片哈希校验失败。')
  const stream = new Response(buffer).body!.pipeThrough(new DecompressionStream('gzip'))
  const raw = await new Response(stream).arrayBuffer()
  if (raw.byteLength !== chunk.rawSize) throw new Error(`分片 ${chunk.filename} 解压体积与清单不一致。`)
  return raw
}

// Reserve each slice before awaiting its request. Out-of-order completions can
// write directly to the final buffer without retaining a second full copy.
export async function loadLanguageRuntime(
  manifest: RuntimeManifest, base: string, signal: AbortSignal,
  progress: (verifiedBytes: number, totalBytes: number) => void, fetchChunk = fetch,
) {
  signal.throwIfAborted()
  const result = new Uint8Array(manifest.totalRawSize)
  const total = manifest.chunks.reduce((n, chunk) => n + chunk.compressedSize, 0)
  const batch = new AbortController()
  const abort = () => batch.abort(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  let next = 0, offset = 0, verified = 0
  const download = async () => {
    while (next < manifest.chunks.length) {
      batch.signal.throwIfAborted()
      const chunk = manifest.chunks[next++]
      const start = offset
      offset += chunk.rawSize
      const url = `${base}/${chunk.filename}?sha256=${chunk.sha256.slice(0, 12)}`
      const response = await fetchChunk(url, { signal: batch.signal })
      if (!response.ok) throw new Error(`分片 ${chunk.filename} 下载失败（${response.status}）`)
      const raw = await decodeRuntimeChunk(await response.arrayBuffer(), chunk)
      batch.signal.throwIfAborted()
      result.set(new Uint8Array(raw), start)
      verified += chunk.compressedSize
      progress(verified, total)
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(4, manifest.chunks.length) }, download))
    return result
  } catch (error) {
    batch.abort(error)
    throw error
  } finally {
    signal.removeEventListener('abort', abort)
  }
}
