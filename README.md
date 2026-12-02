# 扩展 · dsh-toolbox

把 **插件市场（dshmarket）**、**技能管理（Skills Manager）** 与 **MCP 管理（dsh-skill-mcp-panel）**
合并成侧栏上的一个入口，内部三个页签：

| 插件市场 | 技能管理 | MCP |
| --- | --- | --- |
| ![市场](docs/images/tb.png) | ![技能管理](docs/images/skills.png) | ![MCP](docs/images/mcp.png) |

- 侧栏只保留一个「扩展」图标，三个原插件的入口行被停用（三个包本身仍需保持安装）
- Host 侧在运行期把三个包组合进来：市场路由、技能来源、MCP 面板对 `cordis.patch.yml`
  受管围栏的维护，都与单独安装时一致
- Client 侧在构建期内置三个插件的前端快照；升级感知会自动重建（插件启动时、运行期每 60 秒检查，
  面板头部的 `⚠` 角标可点击立即重建并刷新）
- 页签选择记忆在 `localStorage['dsh-toolbox:tab']`，重开面板回到上次的页签

## 安装（从 GitHub）

```bash
dsh plugin --profile desktop add github:xdzhang-ai/dsh-toolbox
```

装完重启 DSH，侧栏会出现「扩展」。三个内置插件以依赖形式随本仓库安装（版本见
`package.json` 的 `dependencies`），不要求事先单独安装；如果你已经装过它们，pnpm 会复用同一份。

升级：

```bash
dsh plugin --profile desktop add github:xdzhang-ai/dsh-toolbox#v1.0.1
```

## 从源码构建

```bash
pnpm install          # 安装三个内置包（构建期依赖）
pnpm run build:client # 重建 client/client.js（约 2 MB，已提交到仓库）
pnpm run check        # 语法检查
```

构建时优先取当前 profile 里实际安装的三个插件版本（保证面板与已装版本一致），找不到时回退到
本仓库 `dependencies` 的版本；产物与版本记录写在 `client/vendor/VERSIONS.json`。安装时**不执行构建脚本**
（pnpm 会拦截 git 包的 prepare），直接使用仓库里提交的、经 CI 校验的产物；升级感知仍会在运行时自动重建。

CI（`.github/workflows/build.yml`）在每次 push/PR 时用锁文件安装、重建，并校验
`client/client.js`、`client/vendor/*.js` 与仓库提交的一致——改了内置版本或 hub 源码后记得把产物一起提交。
打 `v*` 标签会触发 `release.yml` 打包并发布 GitHub Release。

完整设计、验证方式与排查见 [docs/DETAIL.md](docs/DETAIL.md)。
