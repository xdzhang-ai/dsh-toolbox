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

前提：三个内置插件已经装在这个 profile 里（`dshmarket`、`@michengai/dsh-skills-manager`、
`dsh-skill-mcp-panel`）——本包只负责把它们组合成一个入口，不替代它们。

```bash
dsh plugin --profile desktop add github:xdzhang-ai/dsh-toolbox#v1.0.4
```

装完重启 DSH，侧栏会出现「扩展」。安装时不执行任何构建脚本，也不连带安装插件包，直接使用
仓库里提交的、经 CI 校验的客户端快照；运行时升级感知会按 profile 里实际安装的版本自动重建。

升级：把版本号换成新的 tag 重复上面的命令。

## 从源码构建

```bash
# 取三个内置包（只为了生成快照，不进 package.json 依赖）
npm install --no-save --ignore-scripts --legacy-peer-deps \
  dshmarket@1.85.2 @michengai/dsh-skills-manager@1.5.7 dsh-skill-mcp-panel@2.3.12
node scripts/build-client.mjs   # 重建 client/client.js（约 1.9 MB，已提交到仓库）
node --check client/client.js   # 语法检查
```

构建时优先取当前 profile 里实际安装的三个插件版本（保证面板与已装版本一致），找不到时回退到
本仓库 `node_modules`；产物与版本记录写在 `client/vendor/VERSIONS.json`。仓库里提交的版本固定为
`dshToolbox.vendorVersions` 记录的三份 npm 版本，CI 会用它重建并校验一致性。

CI（`.github/workflows/build.yml`）在每次 push/PR 里用 npm 拉取三份固定版本、重建，并校验
`client/client.js`、`client/vendor/*.js` 与仓库提交的一致——改了内置版本或 hub 源码后记得把产物一起提交。
打 `v*` 标签会触发 `release.yml` 重新校验、打包并发布 GitHub Release。

完整设计、验证方式与排查见 [docs/DETAIL.md](docs/DETAIL.md)。
