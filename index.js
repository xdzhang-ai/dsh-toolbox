/**
 * DSH 扩展（Host 侧）。
 *
 * 三个被打包的插件仍然完整安装，只是不再各自挂载 Loader 行；本插件把它们作为
 * 子插件组合进来，于是它们的 Web 路由、remote 贡献、命令、技能来源和 MCP 的
 * patch 围栏维护全部照旧，而界面入口由本插件的客户端统一接管（一个侧栏图标，
 * 三个页签）。
 */
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const name = 'dsh-toolbox'

/** 组合顺序无关紧要：三者互不依赖，只共享 Host 服务。 */
const SUBSYSTEMS = [
  { key: 'market', spec: 'dshmarket' },
  { key: 'skills', spec: '@michengai/dsh-skills-manager' },
  { key: 'mcp', spec: 'dsh-skill-mcp-panel' },
]

const ROUTE = '/dsh-toolbox'

const PLUGIN_ROOT = dirname(fileURLToPath(import.meta.url))
const BUILD_SCRIPT = join(PLUGIN_ROOT, 'scripts', 'build-client.mjs')
const VERSIONS_FILE = join(PLUGIN_ROOT, 'client', 'vendor', 'VERSIONS.json')
// 客户端模块 id 与宿主图里的包名一致：GitHub 安装时包名变化，统一从 package.json 取。
const SELF = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8')).name

/** 三个包升级后，客户端快照需要重建；这里记录重建状态，供 /sync 与日志查询。 */
let buildInFlight = null
let lastBuild = null

const require = createRequire(import.meta.url)

/**
 * 定位 profile 中安装的包。
 *
 * 本插件以链接方式安装在工作区，因此 Node 从它自身目录出发找不到 profile 的
 * `node_modules`；这里显式从 profile 起步解析。
 */
function resolveInstalled(spec) {
  const paths = searchPaths()
  try {
    return require.resolve(spec, { paths })
  } catch {
    return undefined
  }
}

function searchPaths() {
  const paths = []
  const profileDir = process.env.DSH_PROFILE_DIR
  if (profileDir !== undefined && profileDir !== '') paths.push(join(profileDir, 'node_modules'))
  paths.push(join(process.cwd(), 'node_modules'))
  return paths.filter((path) => existsSync(path))
}

function packageVersion(spec) {
  const main = resolveInstalled(spec)
  if (main === undefined) return null
  let directory = dirname(main)
  for (let depth = 0; depth < 8; depth += 1) {
    const manifest = join(directory, 'package.json')
    if (existsSync(manifest)) {
      try {
        const parsed = JSON.parse(readFileSync(manifest, 'utf8'))
        return typeof parsed.version === 'string' ? parsed.version : null
      } catch {
        return null
      }
    }
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  return null
}

function installedVersions() {
  const versions = {}
  for (const subsystem of SUBSYSTEMS) versions[subsystem.spec] = packageVersion(subsystem.spec)
  return versions
}

function logLine(line) {
  try {
    appendFileSync(reportLogPath(), `${new Date().toISOString()} ${line}\n`)
  } catch {
    // 日志写不进去不影响功能。
  }
}

/** 读取构建产物里记录的内置版本。 */
function readVendored() {
  try {
    const parsed = JSON.parse(readFileSync(VERSIONS_FILE, 'utf8'))
    return {
      generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : null,
      vendored: parsed.vendored !== null && typeof parsed.vendored === 'object' ? parsed.vendored : {},
    }
  } catch {
    return { generatedAt: null, vendored: {} }
  }
}

/** 内置快照与已安装版本之间的差异（任一上游包升级都会出现在这里）。 */
function clientDrift() {
  const installed = installedVersions()
  const { vendored } = readVendored()
  const drift = []
  for (const subsystem of SUBSYSTEMS) {
    const built = vendored[subsystem.spec] ?? null
    const current = installed[subsystem.spec] ?? null
    if (built !== null && current !== null && built !== current) {
      drift.push({ key: subsystem.key, spec: subsystem.spec, built, installed: current })
    }
  }
  return drift
}

function buildEnv() {
  // 桌面端主进程的 execPath 是 Electron 可执行文件；ELECTRON_RUN_AS_NODE 让它按 Node 运行。
  return { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
}

function finishBuild(started, ok, stdout, stderr) {
  const entry = {
    at: new Date().toISOString(),
    ok,
    ms: Date.now() - started,
    stdout: String(stdout || '').trim().slice(0, 4000),
    stderr: String(stderr || '').trim().slice(0, 4000),
  }
  lastBuild = entry
  logLine(`host:build ${JSON.stringify(entry)}`)
  return entry
}

function runBuildSync() {
  const started = Date.now()
  const result = spawnSync(process.execPath, [BUILD_SCRIPT], {
    cwd: PLUGIN_ROOT,
    env: buildEnv(),
    encoding: 'utf8',
    timeout: 120_000,
  })
  return finishBuild(started, result.status === 0, result.stdout, result.error === undefined ? result.stderr : String(result.error))
}

function runBuildAsync() {
  const started = Date.now()
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BUILD_SCRIPT], {
      cwd: PLUGIN_ROOT,
      env: buildEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const settle = (ok) => {
      if (settled) return
      settled = true
      resolve(finishBuild(started, ok, stdout, stderr))
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        // 进程可能已退出。
      }
      settle(false)
    }, 120_000)
    child.stdout?.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr?.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) => {
      stderr += String(error)
      clearTimeout(timer)
      settle(false)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      settle(code === 0)
    })
  })
}

/**
 * 升级感知：内置快照与已安装版本不一致时自动重跑构建脚本。
 *
 * 页面重新加载时会重新请求 boot graph，因此重建完成后刷新页面即可拿到新 bundle；
 * 面板头部的 ⚠ 徽标也可手动触发（GET /dsh-toolbox/sync?build=1）。
 */
function syncClient(reason, mode) {
  const drift = clientDrift()
  if (drift.length === 0) return Promise.resolve({ stale: false, drift, build: lastBuild })
  if (buildInFlight !== null) return buildInFlight
  logLine(`host:drift ${JSON.stringify({ reason, drift })}`)
  const work = mode === 'sync' ? Promise.resolve(runBuildSync()) : runBuildAsync()
  buildInFlight = work
    .then((build) => {
      buildInFlight = null
      return { stale: true, drift, build }
    })
    .catch((error) => {
      buildInFlight = null
      return { stale: true, drift, build: { ok: false, error: String(error) } }
    })
  return buildInFlight
}

function versionsResource(request, ctx) {
  const url = new URL(request.url, 'http://127.0.0.1')
  if (url.pathname === `${ROUTE}/versions`) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
    }
    const body = JSON.stringify({ installed: installedVersions() })
    return new Response(request.method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    })
  }
  if (url.pathname === `${ROUTE}/report`) return reportResource(request)
  if (url.pathname === `${ROUTE}/graph`) return graphResource(request, ctx)
  return new Response('not found', { status: 404 })
}

/**
 * 客户端诊断通道。
 *
 * 页面里的 Client bundle 是否执行、apply 是否抛错，Host 侧看不到；这里给客户端
 * 一个同源落点，把阶段与错误写进 profile 目录的日志，便于排查。GET 返回日志。
 */
function reportLogPath() {
  const profileDir = process.env.DSH_PROFILE_DIR
  return join(profileDir === undefined || profileDir === '' ? process.cwd() : profileDir, 'dsh-toolbox-report.log')
}

async function reportResource(request) {
  const path = reportLogPath()
  if (request.method === 'GET' || request.method === 'HEAD') {
    const url = new URL(request.url, 'http://127.0.0.1')
    const data = url.searchParams.get('data')
    if (data !== null && data !== '') {
      try {
        appendFileSync(path, `${new Date().toISOString()} ${decodeURIComponent(data).slice(0, 6000)}\n`)
      } catch {
        // 日志写不进去不应该影响页面。
      }
      return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
    }
    const text = existsSync(path) ? readFileSync(path, 'utf8') : ''
    return new Response(request.method === 'HEAD' ? null : text, {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD, POST' } })
  let text = ''
  try {
    text = await request.text()
  } catch {
    text = ''
  }
  try {
    appendFileSync(path, `${new Date().toISOString()} ${text.slice(0, 6000)}\n`)
  } catch {
    // 日志写不进去不应该影响页面。
  }
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}

/**
 * 报出 web 侧真正下发的 boot graph，用来确认容器包的客户端行是否被 client-modules 认可。
 */
function graphResource(request, ctx) {
  const clientModules = ctx.get('clientModules')
  if (clientModules === undefined || clientModules === null) {
    return new Response(JSON.stringify({ available: false, reason: 'clientModules service not mounted' }), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
  let detail
  try {
    const graph = clientModules.graph()
    const rows = graph === undefined || graph === null ? [] : (graph.rows ?? graph.graph ?? [])
    detail = {
      available: true,
      rev: graph?.rev ?? null,
      keys: graph === undefined || graph === null ? [] : Object.keys(graph),
      release: graph?.release ?? null,
      ids: (Array.isArray(graph?.entries) ? graph.entries : []).map((entry) => (typeof entry === 'string' ? entry : (entry?.id ?? entry?.name ?? String(entry)))),
      batchSizes: (Array.isArray(graph?.batches) ? graph.batches : []).map((batch) => (Array.isArray(batch) ? batch.length : typeof batch === 'string' ? batch.length : -1)),
      self: {
        clientPath: clientModules.clientPath(SELF) ?? null,
        rebuilt: clientModules.rebuilt(SELF) ?? null,
      },
    }
  } catch (error) {
    detail = { available: true, error: String(error) }
  }
  return new Response(JSON.stringify(detail), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/**
 * 同步状态 / 手动重建。
 *
 * GET /dsh-toolbox/sync         —— 返回差异、最近一次构建与是否正在构建
 * GET /dsh-toolbox/sync?build=1 —— 立即重建（等待完成再返回），供 ⚠ 徽标点击
 */
async function syncResource(request) {
  const url = new URL(request.url, 'http://127.0.0.1')
  const wantsBuild = url.searchParams.get('build') === '1'
  if (wantsBuild && (request.method === 'GET' || request.method === 'POST')) {
    await syncClient('manual', 'sync')
  }
  if (request.method !== 'GET' && request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { allow: 'GET, POST' } })
  }
  const { generatedAt, vendored } = readVendored()
  const body = JSON.stringify({
    ok: lastBuild === null ? true : lastBuild.ok !== false,
    generatedAt,
    vendored,
    installed: installedVersions(),
    drift: clientDrift(),
    building: buildInFlight !== null,
    lastBuild,
  })
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** 把本前缀下的几个资源分派出去。 */
function routeResource(request, ctx) {
  const url = new URL(request.url, 'http://127.0.0.1')
  if (url.pathname === `${ROUTE}/sync`) return syncResource(request)
  if (url.pathname === `${ROUTE}/graph`) return graphResource(request, ctx)
  if (url.pathname === `${ROUTE}/report`) return reportResource(request)
  if (url.pathname === `${ROUTE}/versions`) return versionsResource(request, ctx)
  return new Response('not found', { status: 404 })
}

function registerVersionsRoute(ctx) {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(
      () => webCtx.webServer.register({ kind: 'prefix', path: ROUTE, resource: (request) => routeResource(request, ctx) }),
      'dsh-toolbox: versions route',
    )
  })
}

/**
 * 补 opencode 网关要求的会话路由头。
 *
 * `opencode.ai` / `opencode.com` 会拒绝不带 `x-opencode-session` 的请求
 * （400 MissingSessionID）。DSH 的会话内请求由 pi-ai 自动带上该头，但
 * `/find-plugin`、市场 AI 推荐这类「一次性模型调用」没有 sessionId，于是
 * 头是缺的。这里在 `llm-pi-ai/request-headers` 瀑布里补一个一次性 UUID：
 * 调用方已经带了就不覆盖（用户自定义 header 永远优先）。
 */
const OPENCODE_HOSTS = ['opencode.ai', 'opencode.com']

export function isOpencodeEndpoint(url) {
  let host
  try {
    host = new URL(String(url ?? '')).hostname.toLowerCase()
  } catch {
    return false
  }
  return OPENCODE_HOSTS.some((base) => host === base || host.endsWith('.' + base))
}

export function withOpencodeSession(request, headers) {
  try {
    // 会话内请求由 pi-ai 按 sessionId 自动带头；这里只补「没有会话」的一次性调用。
    if (request?.sessionId !== undefined) return headers
    if (!isOpencodeEndpoint(request?.baseURL)) return headers
    const next = new Headers(headers)
    if (next.has('x-opencode-session')) return next
    next.set('x-opencode-session', randomUUID())
    return next
  } catch {
    return headers
  }
}

function registerProviderHeaders(ctx) {
  ctx.effect(
    () =>
      ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
        const composed = next()
        return withOpencodeSession(request, composed)
      }),
    'dsh-toolbox: opencode session header',
  )
}

export function apply(ctx) {
  describeClientDeclaration()
  // 升级感知：启动时对齐一次内置快照，之后每分钟检查（页面下次加载即拿到新 bundle）。
  void syncClient('boot', 'sync')
    .then((outcome) => {
      if (!outcome.stale) return
      const summary = outcome.drift
        .map((entry) => `${entry.spec} ${entry.built ?? '—'} → ${entry.installed ?? '—'}`)
        .join('，')
      if (outcome.build && outcome.build.ok === false) {
        ctx.logger?.warn?.(`dsh-toolbox: 检测到升级（${summary}），但自动重建失败，见 dsh-toolbox-report.log`)
      } else {
        ctx.logger?.info?.(`dsh-toolbox: 检测到升级（${summary}），内置前端已自动重建`)
      }
    })
    .catch((error) => ctx.logger?.warn?.(`dsh-toolbox: 自动重建出错：${String(error)}`))
  ctx.effect(() => {
    const timer = setInterval(() => {
      void syncClient('timer', 'async')
    }, 60_000)
    timer.unref?.()
    return () => clearInterval(timer)
  }, 'dsh-toolbox: sync timer')
  ctx.effect(() => {
    let cancelled = false
    void (async () => {
      for (const subsystem of SUBSYSTEMS) {
        const main = resolveInstalled(subsystem.spec)
        if (main === undefined) {
          ctx.logger?.warn?.(`dsh-toolbox: 未找到 ${subsystem.spec}，对应页签可能不可用`)
          continue
        }
        let plugin
        try {
          plugin = await import(pathToFileURL(main).href)
        } catch (error) {
          ctx.logger?.warn?.(`dsh-toolbox: 加载 ${subsystem.spec} 失败：${String(error)}`)
          continue
        }
        if (cancelled) return
        try {
          ctx.plugin(plugin, {})
        } catch (error) {
          ctx.logger?.warn?.(`dsh-toolbox: 组合 ${subsystem.spec} 失败：${String(error)}`)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, 'dsh-toolbox: compose subsystems')

  registerVersionsRoute(ctx)
  registerProviderHeaders(ctx)
}

/**
 * 把「本包的客户端声明能否被 client-modules 认出来」写进诊断日志。
 *
 * client-modules 通过 Loader 解析包名、读取最近 package.json 的 `dsh.client` 与
 * `exports["./client"]`；这里用同一套 Node 解析规则先自查一遍，出问题时日志里
 * 能直接看到是哪一环没对上。
 */
function describeClientDeclaration() {
  const profileDir = process.env.DSH_PROFILE_DIR
  const base = profileDir === undefined || profileDir === '' ? process.cwd() : profileDir
  const report = {}
  try {
    const profileRequire = createRequire(join(base, 'package.json'))
    report.main = profileRequire.resolve(SELF)
    report.manifest = profileRequire.resolve(SELF + '/package.json')
    const pkg = JSON.parse(readFileSync(report.manifest, 'utf8'))
    report.name = pkg.name
    report.dshClient = pkg.dsh === undefined ? null : (pkg.dsh.client ?? null)
    report.clientExport = pkg.exports === undefined ? null : (pkg.exports['./client'] ?? null)
    const clientPath = join(dirname(report.manifest), pkg.exports['./client'])
    report.clientPath = clientPath
    report.clientExists = existsSync(clientPath)
    report.clientBytes = existsSync(clientPath) ? readFileSync(clientPath, 'utf8').length : 0
  } catch (error) {
    report.error = String(error && error.message ? error.message : error)
  }
  try {
    appendFileSync(reportLogPath(), `${new Date().toISOString()} ${JSON.stringify({ phase: 'host:describe', detail: report })}\n`)
  } catch {
    // 日志不可写就算了。
  }
}
