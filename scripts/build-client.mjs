// 生成 client/client.js：内置三个插件的客户端 bundle + 我们的三页签 hub。
//
// 用法：node scripts/build-client.mjs
// 三个包升级后重跑本脚本即可；生成物与三个源的版本写在 client/vendor/VERSIONS.json。
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
// 客户端模块 id 必须与宿主图里的包名一致：GitHub 安装时包名可能变化，统一从 package.json 取。
const PKG_NAME = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name
const vendorDir = join(root, 'client', 'vendor')
const require = createRequire(import.meta.url)

const SPECS = [
  { key: 'market', spec: 'dshmarket', file: 'market.js' },
  { key: 'skills', spec: '@michengai/dsh-skills-manager', file: 'skills.js' },
  { key: 'mcp', spec: 'dsh-skill-mcp-panel', file: 'mcp.js' },
]

const MCP_ANCHOR = 'bundleModule.exports.NS = NS;'
const MCP_INJECTION = 'bundleModule.exports.__toolbox = { McpSection, SkillsSection };'

function candidatePaths() {
  const paths = []
  const profileDir = process.env.DSH_PROFILE_DIR
  if (profileDir !== undefined && profileDir !== '') paths.push(join(profileDir, 'node_modules'))
  const home = process.env.DSH_HOME ?? join(process.env.HOME ?? '', '.dsh')
  const profiles = join(home, 'profiles')
  if (existsSync(profiles)) {
    for (const name of readdirSync(profiles)) paths.push(join(profiles, name, 'node_modules'))
  }
  paths.push(join(root, 'node_modules'))
  return paths.filter((path) => existsSync(path))
}

function locate(spec) {
  let main
  try {
    main = require.resolve(spec, { paths: candidatePaths() })
  } catch (error) {
    throw new Error(`找不到 ${spec}：请确认它已安装在当前 profile 中（DSH_PROFILE_DIR 可覆盖）`)
  }
  let directory = dirname(main)
  for (let depth = 0; depth < 8; depth += 1) {
    const manifest = join(directory, 'package.json')
    if (existsSync(manifest)) {
      const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
      if (pkg.name === spec) {
        const exported = pkg.exports && pkg.exports['./client']
        const clientPath =
          typeof exported === 'string' ? exported : exported && (exported.default ?? exported.import)
        if (typeof clientPath !== 'string') throw new Error(`${spec} 没有导出 ./client`)
        return { directory, pkg, clientFile: join(directory, clientPath) }
      }
    }
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  throw new Error(`${spec} 的 package.json 无法定位`)
}

function vendorOne(entry) {
  const found = locate(entry.spec)
  let source = readFileSync(found.clientFile, 'utf8')
  const registration = /id:\s*["']([^"']+)["']/.exec(source.slice(0, 400))
  if (!registration) throw new Error(`${entry.spec} 的客户端 bundle 没有注册 id，布局可能已变化`)
  if (registration[1] !== entry.spec) {
    throw new Error(`${entry.spec} 的客户端 bundle 注册的是 ${registration[1]}，与包名不一致`)
  }
  if (entry.key === 'mcp') {
    if (source.indexOf(MCP_ANCHOR) === -1) {
      throw new Error(`${entry.spec} 缺少锚点 ${MCP_ANCHOR}，无法导出 MCP 面板组件`)
    }
    source = source.replace(MCP_ANCHOR, `${MCP_INJECTION}\n        ${MCP_ANCHOR}`)
  }
  mkdirSync(vendorDir, { recursive: true })
  writeFileSync(join(vendorDir, entry.file), source, 'utf8')
  return {
    key: entry.key,
    spec: entry.spec,
    version: found.pkg.version,
    file: entry.file,
    length: source.length,
  }
}

function readHub() {
  return readFileSync(join(root, 'client', 'src', 'hub.js'), 'utf8').trimEnd()
}

function generate(vendored) {
  const versions = {}
  const ids = {}
  const order = []
  for (const entry of vendored) {
    versions[entry.spec] = entry.version
    ids[entry.key] = entry.spec
    order.push(entry.spec)
  }

  const parts = []
  parts.push('/* ' + PKG_NAME + ' 客户端（生成文件，请勿手工编辑）。')
  parts.push(' * 生成命令：node scripts/build-client.mjs')
  parts.push(` * 内置前端：${vendored.map((entry) => `${entry.spec}@${entry.version}`).join('、')}`)
  parts.push(' */')
  parts.push('(function () {')
  parts.push('"use strict";')
  parts.push(`var VENDORS = ${JSON.stringify(versions, null, 2)};`)
  parts.push(`var VENDOR_IDS = ${JSON.stringify(ids, null, 2)};`)
  parts.push(`var VENDOR_ORDER = ${JSON.stringify(order)};`)
  parts.push('var regs = Object.create(null);')
  parts.push('var vendorCache = Object.create(null);')
  parts.push('var realLoad = window.__ModuleLoader__.load;')
  parts.push('var vendorBootError = null;')
  parts.push('try {')
  parts.push(
    'fetch("/dsh-toolbox/report?data=" + encodeURIComponent(JSON.stringify({ phase: "script:start", at: Date.now(), loader: typeof window.__ModuleLoader__, ua: navigator.userAgent })), { cache: "no-store" }).catch(function () {});',
  )
  parts.push('} catch (error) { void error }')
  parts.push(
    'window.__ModuleLoader__.load = function (registration) { if (registration && typeof registration.id === "string") regs[registration.id] = registration; };',
  )
  parts.push('try {')
  for (const entry of vendored) {
    parts.push(`/* ---- 内置：${entry.spec}（${entry.version}） ---- */`)
    parts.push(readFileSync(join(vendorDir, entry.file), 'utf8').trimEnd())
  }
  parts.push('} catch (error) {')
  parts.push('vendorBootError = error;')
  parts.push('} finally {')
  parts.push('window.__ModuleLoader__.load = realLoad;')
  parts.push('}')
  parts.push('try {')
  parts.push(
    'fetch("/dsh-toolbox/report?data=" + encodeURIComponent(JSON.stringify({ phase: "script:loaded", at: Date.now(), ids: Object.keys(regs), vendorBootError: vendorBootError === null ? null : String(vendorBootError && vendorBootError.message || vendorBootError) })), { cache: "no-store" }).catch(function () {});',
  )
  parts.push('} catch (error) { void error }')
  parts.push('function vendorExports(spec, require) {')
  parts.push('if (vendorCache[spec]) return vendorCache[spec];')
  parts.push('var registration = regs[spec];')
  parts.push('if (!registration || typeof registration.factory !== "function") {')
  parts.push(
    'throw new Error("[dsh-toolbox] 内置前端缺少 " + spec + "，请运行 node scripts/build-client.mjs 重新生成客户端");',
  )
  parts.push('}')
  parts.push('var exports = registration.factory(require);')
  parts.push('vendorCache[spec] = exports;')
  parts.push('return exports;')
  parts.push('}')
  parts.push('function __toolboxFactory(require) {')
  parts.push(readHub().replaceAll('@local/dsh-toolbox', PKG_NAME))
  parts.push('}')
  parts.push('window.__ModuleLoader__.load({')
  parts.push('id: "' + PKG_NAME + '",')
  parts.push('factory: function (require) { return __toolboxFactory(require); }')
  parts.push('});')
  parts.push('})();')
  return `${parts.join('\n')}\n`
}

const vendored = SPECS.map((entry) => vendorOne(entry))
const vendoredMap = Object.fromEntries(vendored.map((entry) => [entry.spec, entry.version]))
const versionsPath = join(vendorDir, 'VERSIONS.json')
let previousVersions = null
try {
  previousVersions = JSON.parse(readFileSync(versionsPath, 'utf8'))
} catch (error) {
  void error
}
// 版本组合没变时保留旧时间戳：重复构建不会产生 diff，CI 才能用 git diff 校验产物。
const generatedAt =
  previousVersions !== null && JSON.stringify(previousVersions.vendored) === JSON.stringify(vendoredMap)
    ? previousVersions.generatedAt
    : new Date().toISOString()
writeFileSync(versionsPath, `${JSON.stringify({ generatedAt, vendored: vendoredMap }, null, 2)}\n`, 'utf8')

const output = generate(vendored)
writeFileSync(join(root, 'client', 'client.js'), output, 'utf8')
console.log(
  `client/client.js 已生成：${(output.length / 1024).toFixed(0)} KiB，内置 ${vendored
    .map((entry) => `${entry.spec}@${entry.version}`)
    .join('、')}`,
)
