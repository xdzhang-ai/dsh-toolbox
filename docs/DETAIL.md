# 扩展（dsh-toolbox）

把 **插件市场（dshmarket）**、**技能管理（Skills Manager）** 和 **MCP 管理（dsh-skill-mcp-panel）** 合并成
一个侧栏入口、三个页签的面板：

![市场页签](images/tb.png)

| 页签 | 内容 | 来源 |
| --- | --- | --- |
| 插件市场 | 浏览 / 搜索 / 安装 / 更新 / 卸载插件，设置页与「插件」设置区页签照旧 | `dshmarket` |
| 技能管理 | 技能来源、启用状态、导入与回收站 | `@michengai/dsh-skills-manager` |
| MCP | 服务器增删改、原始 JSON、测试、重载、OAuth、工具过滤、分组 | `dsh-skill-mcp-panel` |

| 技能管理 | MCP |
| --- | --- |
| ![技能管理页签](images/skills.png) | ![MCP 页签](images/mcp.png) |

## 它是怎么合并的

三个插件的界面不是重写的，而是原样搬运：

- **Host 侧**由 `index.js` 在运行期把三个包作为子插件组合进来（`ctx.plugin`）。因此它们的
  Web 路由、remote 贡献、`/find-plugin` 命令、技能来源提供者，以及 MCP 面板对
  `cordis.patch.yml` 中 `# >>> dsh-skill-mcp-panel:mcp:begin` 围栏的维护，全部与单独安装时一致。
- **Client 侧**在构建期把三个插件的客户端 bundle（它们自带的 `window.__ModuleLoader__.load` 注册）
  原样内置进 `client/client.js`，再用一层 `ctx` 门面调用它们的 `apply`：只截获
  `main` 与 `sidebar.panellist` 的注册（保留组件与注入面），其余注册照常落到真实槽位。
  所以市场的设置页 / 插件页签 / 安装提示、技能管理的设置页都还在，而侧栏只留下一个图标。
- 旧入口的 `main` key（`dsh-market`、`skills-manager`、`skill-mcp`）仍注册为直达对应页签的别名，
  既有深链与命令不会失效。

本插件的 `cordis.patch.yml` 停用三个原插件的 Loader 行（`dsh-market`、`skills-manager`、
`skill-mcp-panel`）；三个包本身**必须保持安装**，Host 代码正是从它们加载的。

页签状态存在 `localStorage['dsh-toolbox:tab']`（`market` / `skills` / `mcp`），点「扩展」回到上次的页签；
头部「返回会话」回到进入前的会话。三个旧 `main` key 仍注册成别名，点击直接落到对应页签。

## 界面结构

- 页头参照「自动化任务」：第一行是 20px 的「扩展」标题（右侧放重建角标与「返回会话」），
  第二行是 28px 高的 pill 页签「插件市场 / 技能管理 / MCP」，与内容列同为 1200px 居中。
- 页头固定 1200px 居中（切换页签不会横向跳动）；市场、技能管理内容列同为 1200px，与标题、页签左边缘对齐。
  MCP 内容较少，单独收窄到 960px 并居中。
- 页内边距对齐内置「自动化任务」页的节奏：顶部 `clamp(20px,2.6vw,30px)`、底部 48px、
  两侧 `clamp(22px,3.4vw,44px)`；市场页因为自带页头，上下略收（`clamp(18px,2.4vw,28px)` / 40px）。
- 滚动页签使用 `scrollbar-gutter: stable both-edges`，滚动条出现时左右仍然对称居中。

## 客户端注册要点（改客户端前必读）

客户端 factory 必须**显式声明注入面**。cordis 的客户端 runner 只把插件 `inject` 里列出的服务注入给
`apply(ctx)`；漏写时 `ctx.locale` / `ctx.slots` 都是空对象，表现为整页注册失败而不是局部报错：

```
Error: cannot get property "locale" without inject
Error: cannot get property "slots" without inject
```

本插件 `client/src/hub.js` 末尾的导出因此是：

```js
var inject = ['slots', 'locale', 'theme', 'remote', 'sessions', 'layout']
return { name: '@local/dsh-toolbox', inject: inject, apply: apply }
```

这段列表来自三个原插件自己的 `inject` 数组（`dshmarket` 的 `['slots','locale','theme']`、
MCP 面板的 `['slots','locale','remote','sessions','layout']`、技能管理对 `layout` / `uiWorkspace` 的
动态注入）。`package.json` 里的 `dsh.client.inject` 是**模块名**，与这里 factory 的**服务名**是两回事，
两边都要齐。改完客户端记得 `node scripts/build-client.mjs` 重建。

## 验证方式

不依赖手动点界面，用一份独立的验证 profile + 无头 Chrome 走完整链路：

1. 复制 `~/.dsh/profiles/desktop` 的 `cordis.yml` / `cordis.patch.yml` / `package.json` 成 `~/.dsh/profiles/tb-verify`，
   并把 `node_modules` 软链到 desktop 的那份，避免再装一遍三方包。
2. `dsh --profile tb-verify --no-open --port 59792` 启动（注意不是 `dsh web …`，该子命令不收 profile 参数）。
   日志里会打印一次性的 `?token=` 登录链接，换取 `dsh-auth-*` cookie。
3. 客户端每次 `apply` 都会往 `/dsh-toolbox/report?data=<json>` 发 GET beacon，落在
   `$DSH_PROFILE_DIR/dsh-toolbox-report.log`。正常一次加载的比赛顺序是
   `script:start → script:loaded → hub:enter → apply:start → vendor:ok ×3 → apply:end`，
   `apply:end` 的 `captured` 应含 `main`/`sidebar` 的注册键，且**不应**出现 `guard:*` 报错。
4. 用无头 Chrome 连 CDP 断言界面：`--headless=new --remote-debugging-port=9333` 打开页面，`Runtime.evaluate`
   检查侧栏存在 `aria-label="扩展"`、面板页签为「插件市场 / 技能管理 / MCP」，再逐个 `click()` 页签截图。

beacon 必须用 **GET + 查询参数**：桌面版对客户端自定义路由只放行 GET，POST 会在到达 handler 之前
被框架层 405 掉（`Failed to load resource: 405`），日志里则一行都不会出现。

## 安装与发布（GitHub）

源码与构建产物都在 <https://github.com/xdzhang-ai/dsh-toolbox>：

```bash
dsh plugin --profile desktop add github:xdzhang-ai/dsh-toolbox          # 主分支
dsh plugin --profile desktop add github:xdzhang-ai/dsh-toolbox#v1.0.0   # 指定标签
```

- 本包 **不把三个插件写进 `package.json` 依赖**：git 安装在 pnpm 里会先装 devDependencies 并解析
  DSH 运行时包的 peer（npm 上只有 `next`/`alpha` 标签，匹配不到 `>=0.2.2 <0.2.3-0`），因此依赖清单保持为空，
  三个插件由用户按原方式安装（profile 里本来就有）。
- 固定快照版本记录在 `package.json` 的 `dshToolbox.vendorVersions`（`dshmarket@1.85.2`、
  `@michengai/dsh-skills-manager@1.5.7`、`dsh-skill-mcp-panel@2.3.12`）与 `client/vendor/VERSIONS.json`。
- 安装时**不执行构建脚本**（仓库没有 `prepare`），直接使用提交的 `client/client.js`；运行时升级感知
  再按 profile 里实际版本重建。
- `.github/workflows/build.yml`：push / PR 时 `npm install --no-save --ignore-scripts --legacy-peer-deps`
  拉取三份固定版本、重建，并 `git diff --exit-code` 校验 `client/client.js` 与 `client/vendor/*.js`。
- `.github/workflows/release.yml`：打 `v*` 标签时重新构建、校验并 `npm pack`，把 tarball 附到 GitHub Release。

本地开发仍在 `/Users/winter/zxd/projects/dsh/plugin/dsh-toolbox/`：改完源码跑
`env -u DSH_PROFILE_DIR node scripts/build-client.mjs`（不带头部 env 时会优先取桌面 profile 的版本），
提交并打标签；桌面 profile 通过 `dsh plugin ... add github:...#vX.Y.Z` 升级，不再用本地 `link:`。

## 内置的前端版本

见 `client/vendor/VERSIONS.json`。当前构建：

- `dshmarket@1.85.2`
- `@michengai/dsh-skills-manager@1.5.7`
- `dsh-skill-mcp-panel@2.3.12`（npm 版；运行时升级感知会按 profile 里实际安装的版本重建，如 2.3.16）

Host 代码永远取已安装包的最新版，只有**界面快照**绑定在构建时。当内置版本与已安装版本不一致时，
面板头部会出现一个 `⚠` 角标（悬停显示差异），点它即重建并刷新。

### 升级感知（自动重建）

不需要手动跑构建：Host 侧在以下时机比较 `client/vendor/VERSIONS.json` 与已安装包版本，
发现差异就自动调用 `scripts/build-client.mjs` 重建快照（桌面端用 `ELECTRON_RUN_AS_NODE=1`
让 Electron 可执行文件按 Node 运行，单次构建约 100 ms）：

- **插件启动时**同步重建 —— 升级后重启 DSH，页面加载时拿到的就是新界面；
- **运行期间每 60 秒**检查一次 —— 上游包被就地升级后，下一次页面加载即生效；
- **点击 `⚠` 角标** —— 立即重建并 `location.reload()`，不用重启；
- **`GET /dsh-toolbox/sync`** 返回差异与最近一次构建结果，`?build=1` 立即重建（POST 也接受）。

每次检测与构建都会写进 `$DSH_PROFILE_DIR/dsh-toolbox-report.log`（`host:drift` / `host:build`），
构建失败时日志里有完整 stderr，`⚠` 角标会变成红色提示。

需要手动重建时（排障用）：

```bash
cd <本包目录>
node scripts/build-client.mjs
```

脚本优先从 `$DSH_PROFILE_DIR/node_modules`（或 `~/.dsh/profiles/*/node_modules`）解析三个包——这样面板界面
始终跟着 profile 里实际安装的版本走；profile 里找不到时，回退到本包自己的 `node_modules`（GitHub 安装时由
`dependencies` + 锁文件提供的固定版本）。找到后原样复制其客户端 bundle 到 `client/vendor/`，只对 MCP 面板插入
一行导出（`__toolbox = { McpSection, SkillsSection }`），再拼上 `client/src/hub.js` 生成 `client/client.js`。
升级任一插件后重跑即可，然后刷新页面。

## 限制与排查

- **界面是快照**：三个插件升级后，Host 行为立即生效；界面由升级感知自动重建（见上），
  若自动重建失败，点 `⚠` 角标或手动运行构建脚本。
- **页签空白 / 报错**：先看是否是某个包缺失（`dsh-toolbox: 未找到 <包名>` 会写进 Host 日志）；
  若三个包都在，重跑构建脚本，并确认 `client/vendor/` 与 `client/client.js` 已更新。
- **市场页**使用 `surface: "settings"` 的完整版式（它自带滚动容器）；若将来版式变化导致溢出，
  在 `client/src/hub.js` 中把 `render({ surface: 'settings' })` 改成 `'sidebar'` 后重建。
- **客户端本人诊断**：客户端把启动阶段以 GET 信标写到 `/dsh-toolbox/report?data=…`，
  Host 落到 `$DSH_PROFILE_DIR/dsh-toolbox-report.log`；`/dsh-toolbox/graph` 则打印当前 web
  boot graph（含本包是否在内）。界面没出来时先看这两个端点：
  `curl "http://127.0.0.1:<port>/dsh-toolbox/report?token=$TOKEN"`。
- **客户端插件必须导出 `inject`**：客户端 Runner 只把 `inject` 里声明的服务挂到 `ctx` 上，
  未声明时访问 `ctx.locale` / `ctx.slots` 会直接抛 `cannot get property "…" without inject`。
  本包声明了并集 `['slots','locale','theme','remote','sessions','layout']`。
- **`/find-plugin` 报 `MissingSessionID`（opencode 网关）**：`opencode.ai` / `opencode.com`
  会拒绝不带 `x-opencode-session` 的请求；DSH 的会话内请求由 pi-ai 按 sessionId 自动带头，
  而 `/find-plugin`、市场 AI 推荐这类一次性调用没有 sessionId。本包在
  `llm-pi-ai/request-headers` 瀑布里为 opencode 端点补一个一次性 UUID（调用方已有该头时不覆盖），
  因此这类请求也能通过。Host 侧改动，若当前进程里还没生效，重启 DSH 即可。
- **不要同时启用原三个行**：手动重新启用会把对应侧栏图标和 `main` key 抢回去；本插件不去对抗这种选择。
- **客户端重建后的页面加载**：`client/client.js` 更新后 DSH 会重新加载页面并拉取新 bundle；若界面仍是旧版，
  退出并重开应用窗口即可（页面缓存按 bundle 内容哈希区分，不会拿到旧内容）。
- **诊断日志**：`$DSH_PROFILE_DIR/dsh-toolbox-report.log` 记录每次加载的 beacon，排查「页签空白 / 注册失败」
  时先看它；正常不需要清理。

## 许可与出处

内置的客户端代码来自各自上游，遵循其许可证，未做功能改动：

- `dshmarket` — MIT（https://github.com/dsh-market/dsh-market）
- `@michengai/dsh-skills-manager` — Apache-2.0（https://github.com/MichengAI/dsh-skills-manager）
- `dsh-skill-mcp-panel` — MIT（https://github.com/Fishquito7/dsh-skill-mcp-panel）
