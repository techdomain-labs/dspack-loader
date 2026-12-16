# AGENTS.md

适用于整个仓库。开发分支是 `Develop`，发版靠 tag；用户安装时 pin tag（`github:techdomain-labs/dspack-loader#vX.Y.Z`）。

## 提交前必须做的事

1. **改了什么，就更新描述它的文档**（对照下面的「文档地图」）。README 与 README.zh 是成对文件，两边都要改；`docs/*.md` 是中文技术文档，改动要落到对应的那一篇。
2. **在 `CHANGELOG.md` 最上方新增 `## [待发布]` 段并写一条**，写可观察的行为变化与原因，而不是“修了点东西”。发版时把该段整体改成 `## [X.Y.Z] - YYYY-MM-DD`，改 `package.json` 的 `version`，打同名 tag 并推送；发完就没有「待发布」段，直到下一次变更。
3. **跑测试**：`npm test`。纯 Node，无依赖，不需要安装。行为改动必须带测试；动了 `lib/client.js` 就必须同步 `tests/client.test.mjs`。
4. 在**临时需求分支**上提交，提交完毕后**停下来等用户人工审核**，再以 PR 合入 `Develop`（见「分支与合并」）。`Develop` 只接受合并提交，不直接落开发提交；PR 开完**停下来等用户人工审核**，用户明确同意后才合并。

完成判据：代码和它的文档出现在**同一次提交**里；逐条核对文档中的命令、字段名、路径、默认值是否与改动后的行为一致——不只是链接没坏。

## 分支与合并

- `Develop` 是集成分支：只收合并提交。**不直接在 `Develop` 上开发提交，也不 force-push 它。**
- 每个需求从最新 `Develop` 切一条**临时需求分支**（用完即删，不长期保留），命名 `<type>/<slug>`，`type` 用 `feat` / `fix` / `docs` / `chore` / `test`（例：`fix/ci-node22`、`docs/pr-flow`）。
- 流程：分支上提交 → `git push -u origin <branch>` → GitHub 开 **PR** → **用户人工审核** → 用户同意后合并 PR（merge commit）→ 删除该分支。
- **合入必须人工放行，这一步不归 agent。** agent 可以自己切分支、提交、推送、开 PR，但**不得自行合并**——不论是调 API、`gh pr merge` 还是本地 `git merge`。PR 开完就停下，把 PR 链接交给用户，等用户明确表示“同意 / 可以合并 / 批准”再合；用户没有表态就一律视为未同意，保持 PR 打开。
- 远程合并走不通时才退回本地 `git merge --no-ff`，并在提交说明里写明原因——这条退路同样要先拿到用户同意。
- 合并前在同一分支上跑 `npm test`；合并后再确认 `Develop` 的 CI 为绿。
- 例外只有一种：用户明确要求“直接提交”或“你自己合并”，此时按他的话执行，并在提交说明或 PR 里写明原因。

## 文档地图

| 你改了 | 必须同步更新 |
|---|---|
| 包结构、加载生命周期、注册点 | [docs/01-architecture.md](docs/01-architecture.md) |
| skills 的发现、映射与冲突 | [docs/02-skills.md](docs/02-skills.md) |
| MCP 的解析、挂载、trust | [docs/03-mcp.md](docs/03-mcp.md) |
| agents（preset、子会话注入、委派） | [docs/04-agents.md](docs/04-agents.md) |
| commands（包内命令与加载器 `/dspack*`） | [docs/05-commands.md](docs/05-commands.md) |
| hooks（事件、信封、决策） | [docs/06-hooks.md](docs/06-hooks.md) |
| 登记表格式、指纹、`needs-review` | [docs/07-trust-and-registry.md](docs/07-trust-and-registry.md) |
| 命令面/工具面、输出可见性 | [docs/08-surface.md](docs/08-surface.md) |
| 常见故障与处理 | [docs/09-troubleshooting.md](docs/09-troubleshooting.md) |
| 端到端验收流程 | [docs/10-test-prompt.md](docs/10-test-prompt.md) |
| 已知缺口、已/未实测项 | [docs/11-gaps.md](docs/11-gaps.md) |
| Web GUI 面板与两条宿主路由 | [docs/12-panel.md](docs/12-panel.md) |
| 分发方式、改名清单、安装排错 | [docs/13-distribution.md](docs/13-distribution.md) |
| 用户视角的安装步骤 | [README.md](README.md) 与 [README.zh.md](README.zh.md) 的 Install 段 |
| 对外行为变化 | [CHANGELOG.md](CHANGELOG.md) |
| pack 目录格式 / 术语 | [SPEC.md](SPEC.md) / [GLOSSARY.md](GLOSSARY.md) |

## 容易踩的规则

- **浏览器半边是手写的预构建模块**（`lib/client.js`，`window.__ModuleLoader__.load({ id, factory })`）：改它不需要打包步骤，但要更新 `tests/client.test.mjs`；动到槽位、面板或样式时更新 `docs/12-panel.md`。
- **版本声明**在 `package.json` 的 `engines.dsh`；改它要同时改 README 的 Requirements、`SPEC.md` 头部和 `docs/13-distribution.md`（预发布后缀必须写进范围：`^0.3.0` 会拒绝 `0.3.0-rc.1`）。
- **版本号带 DSH 标记**：`package.json` 的 `version` 用 `X.Y.Z+dsh<DSH 版本>`（如 `0.4.2+dsh0.3.0-rc.1`）。`+` 之后是 SemVer build metadata，**不参与排序**；兼容性仍由 `engines.dsh` 强制。tag 保持 `vX.Y.Z`，不带后缀。
- **模块身份**（包名、`cordis.patch.yml` 的行名、`lib/agents.js` 的 `LOADER_PACKAGE`、client 的 `id`/`STYLE_ID`/`NS`）必须一起改，清单见 `docs/13-distribution.md`。
- **不要提交本机状态**：`$DSH_HOME/dspack/registry.json`、profile 的 `package.json` / `cordis.patch.yml`、`node_modules/`、`*.tgz`、`*.log`。
- 文档示例用 `E:/packs/...`、`C:/Users/me/.dsh` 这类通用占位，不写本机真实路径。
- **测试不依赖平台**：用 `process.platform` 分支，不假设 Windows 分隔符或 `pwsh`；CI 跑 Ubuntu + Windows × Node 22/24。

## 子目录规则（按目录自动加载）

DSH 本身就会按目录加载 `AGENTS.md`：项目根（`.git`）到会话 cwd 的**每一级**都会加载；之后 `read` / `write` / `edit` 进入更深的目录时，下一轮请求自动补上那一级的文件（同目录还认 `CLAUDE.md`，本地覆盖认 `AGENTS.local.md` / `CLAUDE.local.md`；用户级与项目级两条链各 64 KiB 预算）。所以目录专属的约束写在各自的 `AGENTS.md` 里，不要都堆在根文件。

| 目录 | 额外约束 |
|---|---|
| `lib/` | [lib/AGENTS.md](lib/AGENTS.md) —— 只用 `ctx` 服务、顶层无副作用、错误走诊断、`client.js` 必须同步测试与 `docs/12` |
| `tests/` | [tests/AGENTS.md](tests/AGENTS.md) —— 伪上下文、平台无关、一个用例一个行为、不改断言凑绿 |
| `docs/` | [docs/AGENTS.md](docs/AGENTS.md) —— 一篇一主题、与代码同步、示例只用占位路径 |
| `examples/` | [examples/AGENTS.md](examples/AGENTS.md) —— 示例必须可登记、执行面改动要标注 `needs-review` |
| `locale/` | 键集合必须与 `lib/client.js` 内 `zh` / `en` 字典一致；缺键会回落到英文 |

新增一个有独立约定的子目录时，放一份同格式的 `AGENTS.md`，并在这张表里加一行。

## 命令

```bash
npm test                              # 全量
node --test tests/loader.test.mjs     # 单个文件

# 日常：临时需求分支 → PR → 用户审核同意 → 合并回 Develop
git switch -c fix/some-bug            # 从最新 Develop 切
git commit -m "fix: ..." && git push -u origin fix/some-bug
# 推送输出里有开 PR 的链接；有 gh 时也可：gh pr create --base Develop --fill
# 把 PR 链接交给用户等审定：agent 不自行合并
# 用户同意后 PR 合并（merge commit）：
git switch Develop && git pull && git branch -d fix/some-bug

# 发版：version 改成 X.Y.Z+dsh<DSH 版本>，把 CHANGELOG 的「待发布」改成 X.Y.Z，再打 vX.Y.Z
git tag -a vX.Y.Z -m "dspack-loader X.Y.Z" && git push origin --tags
```
