import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const root = process.cwd()
const supported = ['jvm', 'node', 'python', 'cpp', 'go', 'rust', 'php', 'ruby']
const shellTargets = { base: 'riscv64', multi: 'riscv64', powershell: 'amd64' }
const family = process.argv.find(arg => arg.startsWith('--family='))?.slice(9) || 'all'
if (!['all', 'lang', 'shell'].includes(family)) throw new Error('family 必须是 all、lang 或 shell')
const productAssets = {
  java: 'jvm', kotlin: 'jvm', groovy: 'jvm', scala: 'jvm', clojure: 'jvm',
  javascript: 'node', typescript: 'node', html: 'node', css: 'node',
  python: 'python', cpp: 'cpp', go: 'go', rust: 'rust', php: 'php', ruby: 'ruby', csharp: 'csharp',
}
const maxFileBytes = 24 * 1024 * 1024
const failures = []
const expect = (condition, message) => { if (!condition) failures.push(message) }
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

const workflow = read('.github/workflows/build-lang-runtimes.yml')
const shellWorkflow = read('.github/workflows/build-shell-runtimes.yml')
const dockerfile = read('runtimes/lang/Dockerfile')
const catalog = read('docs/.vitepress/theme/data/languageContainerRuntimes.ts')
const nodePackage = JSON.parse(read('runtimes/lang/node/package.json'))
const nodeLock = JSON.parse(read('runtimes/lang/node/package-lock.json'))
const component = read('docs/.vitepress/theme/components/LanguageContainerWorkbench.vue')
const siteConfig = read('docs/.vitepress/config.ts')
const playgroundIndex = read('docs/playground/index.md')
const headers = read('docs/public/_headers')
const viteConfig = read('docs/vite.config.ts')
const manifestSchema = JSON.parse(read('docs/public/schemas/runtime-manifest.schema.json'))

expect(workflow.includes('workflow_dispatch:'), '运行时工作流必须仅提供手动入口')
expect(!/^\s*(push|pull_request):/m.test(workflow), '运行时工作流不得由 push 或 pull_request 自动触发')
expect(workflow.includes('--platform linux/riscv64'), 'Docker 镜像必须构建为 linux/riscv64')
expect(workflow.includes('--target-arch=riscv64'), 'container2wasm 必须生成 riscv64')
expect(!/--target-arch=(amd64|x86_64)/i.test(workflow), 'Lang 工作流不得生成 x64 资产')
expect(shellWorkflow.includes('workflow_dispatch:'), 'Shell 运行时工作流必须仅提供手动入口')
expect(!/^\s*(push|pull_request):/m.test(shellWorkflow), 'Shell 运行时工作流不得自动触发')
expect(shellWorkflow.includes('--platform "linux/$ARCH"'), 'Shell Docker 镜像必须按矩阵架构构建')
expect(shellWorkflow.includes('--target-arch="$ARCH"'), 'Shell container2wasm 必须使用相同矩阵架构')
for (const [runtime, arch] of Object.entries(shellTargets)) expect(shellWorkflow.includes(`"runtime":"${runtime}","arch":"${arch}"`), `Shell 矩阵错误：${runtime}/${arch}`)
expect(shellWorkflow.includes('contents: read') && shellWorkflow.includes('contents: write'), 'Shell 构建/发布权限必须分开')
expect(!shellWorkflow.includes('git pull --rebase'), '分支前移时必须停止 Shell 回写')
expect(shellWorkflow.includes('--family shell'), 'Shell 工作流必须生成 shell/* manifest')
expect(shellWorkflow.includes('docs/public/runtime/shell/$RUNTIME/$ARCH'), 'Shell 运行时路径不正确')
expect(component.includes('runtime/lang/${runtime.value.assetId}/riscv64'), '实验台必须按 assetId 使用共享 Lang 运行时路径')
expect(component.includes('parseRuntimeManifest(manifest, runtime.value.assetId)'), '实验台必须按 assetId 校验 manifest')
const loader = read('docs/.vitepress/theme/data/languageRuntimeManifest.ts')
expect(component.includes('await loadTerminalProtocol(') && component.includes('await loadLanguageRuntime('), '实验台必须使用共享终端与分片加载器')
expect(loader.includes('decodeRuntimeChunk(await response.arrayBuffer(), chunk)'), '加载器必须校验并解压 gzip 分片')
expect(loader.includes('?sha256=${chunk.sha256.slice(0, 12)}'), '运行时分片请求必须使用内容哈希隔离旧缓存')
expect(siteConfig.includes("outline: { level: [2, 3], label: '本页目录' }"), '普通文档必须提供中文本页目录')
expect(/^---\r?\n[\s\S]*?aside: false[\s\S]*?\r?\n---/.test(playgroundIndex), '实验台总览必须按页面关闭本页目录')
expect(!playgroundIndex.includes('<LanguageContainerWorkbench'), '实验台总览只展示入口，运行时应在各自的页面加载')
for (const runtime of supported) {
  const page = `docs/playground/${runtime}.md`
  expect(fs.existsSync(path.join(root, page)), `实验台缺少物理资产页面：${runtime}`)
  expect(siteConfig.includes(`link: '/playground/${runtime}'`), `侧栏缺少实验台页面：${runtime}`)
  expect(playgroundIndex.includes(`](/playground/${runtime})`), `实验台总览缺少入口：${runtime}`)
  if (fs.existsSync(path.join(root, page))) {
    const source = read(page)
    expect(/^---\r?\n[\s\S]*?aside: false[\s\S]*?\r?\n---/.test(source), `${runtime} 实验台必须按页面关闭本页目录`)
    expect((source.match(/<LanguageContainerWorkbench/g) ?? []).length === 1, `${runtime} 页面必须且只能包含一个运行时组件`)
  }
}
expect(headers.includes('Access-Control-Allow-Origin: *'), '运行时资产缺少 CORS 响应头')
expect(headers.includes('Cross-Origin-Resource-Policy: cross-origin'), '运行时资产缺少 CORP 响应头')
expect(viteConfig.includes("'Cross-Origin-Opener-Policy': 'same-origin'") && viteConfig.includes("'Cross-Origin-Embedder-Policy': 'require-corp'"), '本地 Vite 服务缺少 Cross-Origin Isolation 响应头')
expect(viteConfig.includes("'Access-Control-Allow-Origin': '*'") && viteConfig.includes("'Cross-Origin-Resource-Policy': 'cross-origin'"), '本地 Vite 服务缺少跨站运行时资产响应头')
expect(viteConfig.includes("String(name).toLowerCase() === 'content-encoding'"), '本地 Vite 服务必须阻止 .gz 分片被 HTTP 层自动解压')
expect(viteConfig.includes("setHeader('Content-Type', 'application/octet-stream')"), '本地 .gz 分片必须作为二进制应用数据返回')
expect(headers.includes('/runtime/*.gz'), 'gzip 分片缓存规则必须使用单个 Cloudflare splat')
expect(!/\/runtime\/\*\/\*\.gz/.test(headers), 'Cloudflare Workers 静态资源的每条 _headers 路径只能使用一个 splat')
expect(manifestSchema.$id === 'https://wasm.2401.xyz/schemas/runtime-manifest.schema.json', '公开 manifest Schema 地址错误')
expect(manifestSchema.required.includes('totalRawSize'), 'manifest Schema 必须要求 totalRawSize')
expect(fs.existsSync(path.join(root, 'runtimes/shell/base/Dockerfile')), '缺少 Shell 基础容器准备配置')
expect(fs.existsSync(path.join(root, 'runtimes/shell/multi/Dockerfile')), '缺少 Shell 多环境准备配置')
expect(fs.existsSync(path.join(root, 'runtimes/shell/powershell/Dockerfile')), '缺少迁入的 PowerShell 容器配置')
expect([workflow, shellWorkflow].every(source => source.includes('node scripts/package-runtime.js')), 'Lang 和 Shell 必须复用公共打包器')
for (const runtime of Object.keys(shellTargets)) {
  expect(shellWorkflow.includes(`- ${runtime}`) || shellWorkflow.includes(`"${runtime}"`), `Shell 工作流缺少 ${runtime}`)
}

for (const runtime of supported) {
  expect(workflow.includes(`- ${runtime}`) || workflow.includes(`"${runtime}"`), `工作流缺少 ${runtime}`)
  expect(dockerfile.includes(`${runtime})`), `Lang Dockerfile 缺少 ${runtime}`)
}
for (const [product, asset] of Object.entries(productAssets)) {
  expect(catalog.includes(`id: '${product}'`), `产品目录缺少 ${product}`)
  expect(catalog.includes(`assetId: '${asset}'`), `产品 ${product} 缺少共享资产 ${asset}`)
}
for (const tool of ['typescript', 'pug', 'html-validate', 'sass', 'postcss', 'postcss-cli', 'autoprefixer', 'stylelint']) {
  expect(typeof nodePackage.dependencies?.[tool] === 'string', `Node 工具链缺少固定依赖 ${tool}`)
}
expect(nodeLock.lockfileVersion === 3, 'Node 工具链必须提交 npm lockfile v3')
expect(workflow.includes('node scripts/report-runtime-sizes.js --write'), '发布工作流必须更新真实尺寸报告')
expect(dockerfile.includes('clojure -P'), 'JVM 镜像必须预取 Clojure 基础依赖')
for (const checksum of ['KOTLIN_SHA256', 'GROOVY_SHA256', 'SCALA_SHA256', 'CLOJURE_TOOLS_SHA256']) {
  expect(dockerfile.includes(checksum), `JVM 固定下载缺少 ${checksum} 校验`)
}
expect(dockerfile.includes('OPENJDK25_PACKAGE=25.0.4_p7-r0'), 'JVM 镜像必须固定 Alpine riscv64 的 OpenJDK 25.0.4 包')
expect(dockerfile.includes('org.clojure/clojure {:mvn/version "1.12.5"}'), 'JVM 镜像必须固定并预取 Clojure 1.12.5')
expect(dockerfile.includes('https://archive.apache.org/dist/groovy/${GROOVY_VERSION}/distribution/'), 'Groovy 固定旧版本必须使用 Apache 永久归档地址')
expect(dockerfile.includes('export PATH="/opt/kotlinc/bin:/opt/groovy/bin:/opt/scala/bin:/opt/node-tools/node_modules/.bin:$PATH"'), '登录 Shell 必须保留 JVM 与 Node 工具目录')
expect(dockerfile.includes('php84') && !dockerfile.includes('php85'), 'Alpine 3.23 riscv64 运行时必须使用稳定仓库的 php84')

const runtimeRoot = path.join(root, 'docs/public/runtime/lang')
const requiredArg = process.argv.find((arg) => arg.startsWith('--require='))
const required = requiredArg ? requiredArg.slice('--require='.length).split(',').filter(Boolean) : []
for (const runtime of required) {
  expect(supported.includes(runtime), `要求校验未知运行时：${runtime}`)
  expect(fs.existsSync(path.join(runtimeRoot, runtime, 'riscv64', 'manifest.json')), `缺少已构建运行时：${runtime}`)
}

const shellRuntimeRoot = path.join(root, 'docs/public/runtime/shell')
const requiredShellArg = process.argv.find((arg) => arg.startsWith('--require-shell='))
const requiredShell = requiredShellArg ? requiredShellArg.slice('--require-shell='.length).split(',').filter(Boolean) : []
for (const runtime of requiredShell) {
  expect(Object.hasOwn(shellTargets, runtime), `要求校验未知 Shell 运行时：${runtime}`)
  expect(fs.existsSync(path.join(shellRuntimeRoot, runtime, shellTargets[runtime] || '', 'manifest.json')), `缺少已构建 Shell 运行时：${runtime}`)
}

if (family !== 'shell' && fs.existsSync(runtimeRoot)) {
  for (const entry of fs.readdirSync(runtimeRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) expect(supported.includes(entry.name), `未登记的 Lang 物理资产目录：${entry.name}`)
  }
  for (const runtime of supported) {
    const directory = path.join(runtimeRoot, runtime, 'riscv64')
    if (!fs.existsSync(directory)) continue
    const manifestPath = path.join(directory, 'manifest.json')
    expect(fs.existsSync(manifestPath), `${runtime} 缺少 manifest.json`)
    if (!fs.existsSync(manifestPath)) continue
    let manifest
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) } catch { failures.push(`${runtime} manifest 不是有效 JSON`); continue }
    expect(manifest.schemaVersion === 1, `${runtime} schemaVersion 错误`)
    expect(manifest.runtimeId === `lang/${runtime}`, `${runtime} runtimeId 错误`)
    expect(manifest.targetArch === 'riscv64', `${runtime} 不是 riscv64`)
    expect(manifest.systemVersion === 'Alpine Linux 3.23', `${runtime} 系统版本错误`)
    expect(manifest.container2wasmVersion === '0.8.4', `${runtime} container2wasm 版本错误`)
    expect(typeof manifest.runtimeVersion === 'string' && manifest.runtimeVersion.length > 0, `${runtime} 缺少实际工具链版本`)
    expect(Array.isArray(manifest.chunks) && manifest.chunks.length > 0, `${runtime} 没有分片`)
    let totalRaw = 0
    for (const chunk of manifest.chunks ?? []) {
      const chunkPath = path.join(directory, chunk.filename)
      expect(/^runtime-[a-f0-9]{12}-part-\d{2,}\.gz$/.test(chunk.filename), `${runtime} 分片文件名不规范：${chunk.filename}`)
      expect(fs.existsSync(chunkPath), `${runtime} 缺少 ${chunk.filename}`)
      if (!fs.existsSync(chunkPath)) continue
      const compressed = fs.readFileSync(chunkPath)
      expect(compressed.length === chunk.compressedSize, `${runtime}/${chunk.filename} 压缩体积不一致`)
      expect(compressed.length <= maxFileBytes, `${runtime}/${chunk.filename} 超过 24 MiB`)
      expect(crypto.createHash('sha256').update(compressed).digest('hex') === chunk.sha256, `${runtime}/${chunk.filename} SHA-256 不一致`)
      try {
        const raw = zlib.gunzipSync(compressed)
        expect(raw.length === chunk.rawSize, `${runtime}/${chunk.filename} 原始体积不一致`)
        expect(raw.length <= 10 * 1024 * 1024, `${runtime}/${chunk.filename} 原始分片超过 10 MiB`)
        totalRaw += raw.length
      } catch { failures.push(`${runtime}/${chunk.filename} 不是有效 gzip`) }
    }
    expect(totalRaw === manifest.totalRawSize, `${runtime} totalRawSize 不一致`)
  }
}

if (family !== 'lang' && fs.existsSync(shellRuntimeRoot)) {
  for (const [runtime, arch] of Object.entries(shellTargets)) {
    const directory = path.join(shellRuntimeRoot, runtime, arch)
    if (!fs.existsSync(directory)) continue
    const manifestPath = path.join(directory, 'manifest.json')
    expect(fs.existsSync(manifestPath), `shell/${runtime} 缺少 manifest.json`)
    if (!fs.existsSync(manifestPath)) continue
    let manifest
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) } catch { failures.push(`shell/${runtime} manifest 不是有效 JSON`); continue }
    expect(manifest.schemaVersion === 1, `shell/${runtime} schemaVersion 错误`)
    expect(manifest.runtimeId === `shell/${runtime}`, `shell/${runtime} runtimeId 错误`)
    expect(manifest.targetArch === arch, `shell/${runtime} 架构必须为 ${arch}`)
    expect(manifest.systemVersion === 'Alpine Linux 3.22', `shell/${runtime} 系统版本错误`)
    expect(manifest.container2wasmVersion === '0.8.4', `shell/${runtime} container2wasm 版本错误`)
    expect(typeof manifest.runtimeVersion === 'string' && manifest.runtimeVersion.length > 0, `shell/${runtime} 缺少实际工具版本`)
    expect(Array.isArray(manifest.chunks) && manifest.chunks.length > 0, `shell/${runtime} 没有分片`)
    let totalRaw = 0
    const wasmHash = crypto.createHash('sha256')
    const names = new Set()
    for (const chunk of manifest.chunks ?? []) {
      const validName = /^runtime-[a-f0-9]{12}-part-\d{2,}\.gz$/.test(chunk.filename)
      expect(validName, `shell/${runtime} 分片文件名不规范：${chunk.filename}`)
      expect(!names.has(chunk.filename), `shell/${runtime} 分片文件名重复：${chunk.filename}`)
      names.add(chunk.filename)
      if (!validName) continue
      const chunkPath = path.join(directory, chunk.filename)
      expect(fs.existsSync(chunkPath), `shell/${runtime} 缺少 ${chunk.filename}`)
      if (!fs.existsSync(chunkPath)) continue
      const compressed = fs.readFileSync(chunkPath)
      expect(compressed.length === chunk.compressedSize, `shell/${runtime}/${chunk.filename} 压缩体积不一致`)
      expect(compressed.length <= maxFileBytes, `shell/${runtime}/${chunk.filename} 超过 24 MiB`)
      expect(crypto.createHash('sha256').update(compressed).digest('hex') === chunk.sha256, `shell/${runtime}/${chunk.filename} SHA-256 不一致`)
      try {
        const raw = zlib.gunzipSync(compressed, { maxOutputLength: 10 * 1024 * 1024 })
        expect(raw.length === chunk.rawSize, `shell/${runtime}/${chunk.filename} 原始体积不一致`)
        expect(raw.length <= 10 * 1024 * 1024, `shell/${runtime}/${chunk.filename} 原始分片超过 10 MiB`)
        totalRaw += raw.length
        wasmHash.update(raw)
      } catch { failures.push(`shell/${runtime}/${chunk.filename} 不是有效 gzip`) }
    }
    expect(totalRaw === manifest.totalRawSize, `shell/${runtime} totalRawSize 不一致`)
    const digest = wasmHash.digest('hex')
    expect(manifest.chunks.every(chunk => chunk.filename.startsWith(`runtime-${digest.slice(0, 12)}-`)), `shell/${runtime} 文件名与完整 WASM 摘要不一致`)
    if (manifest.provenance) expect(manifest.provenance.wasmSha256 === digest, `shell/${runtime} 迁移来源完整 WASM 摘要不一致`)
  }

  const v86Directory = path.join(shellRuntimeRoot, 'v86')
  const v86ManifestPath = path.join(v86Directory, 'manifest.json')
  expect(fs.existsSync(v86ManifestPath), '缺少 shell/v86 manifest.json')
  if (fs.existsSync(v86ManifestPath)) {
    const v86Manifest = JSON.parse(fs.readFileSync(v86ManifestPath, 'utf8'))
    expect(v86Manifest.schemaVersion === 1 && v86Manifest.runtimeId === 'shell/v86' && v86Manifest.targetArch === 'x86', 'shell/v86 manifest 元数据错误')
    let v86Total = 0
    for (const name of ['v86.wasm', 'buildroot-bzimage68.bin', 'seabios.bin', 'vgabios.bin']) {
      const meta = v86Manifest.files?.[name]
      const target = path.join(v86Directory, name)
      expect(Boolean(meta) && fs.existsSync(target), `shell/v86 缺少资产或登记项：${name}`)
      if (!meta || !fs.existsSync(target)) continue
      const bytes = fs.readFileSync(target)
      expect(bytes.length === meta.sizeBytes, `shell/v86/${name} 体积不一致`)
      expect(crypto.createHash('sha256').update(bytes).digest('hex') === meta.sha256, `shell/v86/${name} SHA-256 不一致`)
      v86Total += bytes.length
    }
    expect(v86Total === v86Manifest.totalBytes, 'shell/v86 totalBytes 不一致')
  }
}

if (failures.length) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'))
  process.exit(1)
}
console.log(`Hello WASM runtime check passed (assets: ${family}): ${Object.keys(productAssets).length} Lang products map to ${supported.length} physical runtimes; 3 Shell c2w targets + v86 are configured.`)
