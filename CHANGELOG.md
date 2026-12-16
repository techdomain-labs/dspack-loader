# 修改记录

本文件记录 `@techdomain-ai/dspack-loader` 的可观察变更。格式参考
[Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)；版本号遵循
语义化版本。当前基线见 [docs/11-gaps.md](docs/11-gaps.md)。

## [0.4.4] - 2026-12-16

移除无效的 skill 元数据字段并整理 skills 文档。安装方式为
`github:techdomain-labs/dspack-loader#v0.4.4`。

### 变更

- **移除 skill 的 `whenToUse` 与 `metadata` 字段**：DSH 的模型目录、用户菜单和 `skill` 工具都不使用这两个字段。加载器不再解析、返回或转发 `whenToUse`，也不再给 candidate 写固定的 `metadata: { packId }`（frontmatter 的 `metadata` 从未被读取）。旧包保留它们不会报错，只会被忽略。两个示例 skill 的触发条件已并入 `description`，`docs/02-skills.md` 与 `SPEC.md` 同步更新。

### 文档

- **整理 skills 文档**：`docs/02-skills.md` 按文件格式、调用方式、注册与刷新、冲突、生命周期重排，补全 frontmatter 字段表，并说明 `description` 是唯一的模型路由依据；skill 入口不支持参数提示或占位符替换，需要这些能力请用 commands。

## [0.4.3] - 2026-12-16

续聊已有 dspack 子会话并修复冷恢复注入；同时收录重写后的 README 与 Agent 文档。
安装方式为 `github:techdomain-labs/dspack-loader#v0.4.3`。

### 新增

- **续聊已有子会话**：`dspack_delegate` 仍然每次新建会话；新增模型工具 `dspack_send_message`，按 `agent` + `subagentId` 给同一个 dspack 子会话再发一条消息（运行中的子会话在下一步收到；空闲或已结束的由 DSH 冷恢复后继续）。发送前用 subagent catalog 校验该会话属于调用方、可继续且 `label` 与 `agent` 一致，避免把消息发进别的 agent 的会话。新增 `dspack_list_conversations`（`agent?`、`limit?`，默认 50）列出当前已加载 dspack agent 的可继续会话，供模型按用户意图在「继续旧会话」与「新建会话」之间选择。二者只在存在可委派 agent 时注册，不增加斜杠命令。

### 修复

- **冷恢复的 `expose: subagent` 子会话重新注入**：此前加载器只在新建子会话的 `agent/created` 上注入正文并做工具限制/guard；子会话结束后被 `send_message` 或其他方式冷恢复时，新活实例拿不到这些注入。现在 `agent/created` 的 `source: 'resume'` 会按持久化的 `subagent` descriptor label 找回当前 dspack 定义并重新注入；`expose: session` 子会话仍由 DSH 按自己的 preset 恢复，不重复注入。

### 文档

- **重写中英文 README**：两版现在使用同一套结构——居中标题与简介、安装和 DSH
  兼容版本、快速开始、自建插件包、会话命令、通过 AI 使用，最后是标明为技术实现
  文档的路径索引。首段说明本加载器与 Claude Code、Codex 类似的插件加载方式，并
  链接到所遵循的 Agent Plugins 1.0 规范；实现细节集中指向 `docs/`。同时把 DSH
  兼容范围改正为 `^0.3.0-rc.1`（`<0.4.0`），并补全信任弹窗的默认勾选项，避免
  “更新版本都可安装”和“默认只关执行面”的误读。运行期行为无变化。
- **明确贡献流程的审核顺序**：`AGENTS.md` 的提交前约定写明，在临时需求分支提交
  完毕后先停下来等待用户人工审核，再以 PR 合入 `Develop`；与「PR 开完后等待审核、
  明确同意才合并」的既有规则保持同一语义，避免被误读为提交后自动进入 PR 合并。
- **补全 Agent 文档并修正旧契约**：`docs/04-agents.md` 现在按“文件发现 →
  `agentIndex` → `dspack_delegate` 动态说明 → 会话 preset / 子代理注入 → 两种调用
  入口 → `startActivation`”完整说明模型如何看到 agent、短名为何只能用于自然语言、
  prompt 注入时机和子代理的结果回传。同步修正 `SPEC.md` 中 DSH 0.3.0 已移除的
  `request` 包装，并让 `docs/01`、`docs/08`、`docs/10`、`docs/11` 对动态工具说明、
  显式 `tools` 下的 restrict/guard 与省略 `tools` 时的边界保持一致。文档同时如实
  记录两项核对发现：`maxDepth: 1` 只约束本次创建、不是持久策略（继承的
  `subagent` / `subagent_fork` 按自己的配置或 Host 设置判断，`workflow` 的启动
  路径不传 `maxDepth`）；`TOOL_NAMES` 对 `fs` / `schedule` 的映射落后于
  DSH 0.3.0-rc.1 的实际工具名，会影响子代理的 allow。运行期行为无变化，后两项留待
  单独处理。

## [0.4.2] - 2026-12-13

文档、约定与版本标记；运行期行为无变化，安装方式仍为
`github:techdomain-labs/dspack-loader#v0.4.2`。

### 文档

- **版本号带 DSH 标记**：`package.json` 的 `version` 改为 `X.Y.Z+dsh<DSH 版本>`（本版为 `0.4.2+dsh0.3.0-rc.1`）。`+` 是 SemVer build metadata，不参与排序，`0.4.2` 与 `0.4.2+dsh0.3.0-rc.1` 等价；强制兼容范围仍是 `engines.dsh`，tag 保持 `vX.Y.Z`。README（中英）的 Requirements、`docs/13-distribution.md` 与 AGENTS.md 的发版步骤都已说明“在哪里看”。
- **历史版本对照表**：`docs/13-distribution.md` 新增 tag → `version` → `engines.dsh` 的对照表（`v0.3.0` 是 `^0.2.1-rc.5`，`v0.4.0`/`v0.4.1`/`v0.4.2` 是 `^0.3.0-rc.1`），并说明原始记录永远在 tag 的 `package.json` 里（`git show v0.4.1:package.json`），表只是索引。
- **合并前必须人工放行**：AGENTS.md 的「分支与合并」新增硬性门槛——agent 可以切分支、提交、推送、开 PR，但**不得自行合并**（API、`gh pr merge`、本地 `git merge` 都不行）；开完 PR 停下把链接交给用户，用户明确同意后才合并，未表态视为未同意。提交前清单与命令速查同步。
- **AGENTS.md 增加分支与合并规则**：`Develop` 只收合并提交，开发走**临时需求分支**（用完即删，`feat/` `fix/` `docs/` `chore/` `test/`）→ push → **PR** → 合并（merge commit）→ 删分支；不 force-push `Develop`。远程合并不可用时才退回本地 `git merge --no-ff` 并说明原因。提交前清单与命令速查同步更新；PR 合并已在 `docs/pr-flow` 上实测。
- **AGENTS.md 细化到各子目录**：根文件新增「子目录规则（按目录自动加载）」一节与目录索引；`lib/`、`tests/`、`docs/`、`examples/` 各自新增一份 `AGENTS.md`，分别约束宿主代码、测试、技术文档与示例包。DSH 会从项目根到会话 cwd 逐级加载 `AGENTS.md`，并在 `read`/`write`/`edit` 进入更深目录后自动补上该级文件，所以目录专属约束就近维护，根文件只保留全局规则。

### 修复

- **CI 在 Node 22 与 Linux 上跑不起来**：`npm test` 过去带 `--test-isolation=none`，Node 22 直接拒绝（`node: bad option`），两个 Node 22 矩阵 job 连一条用例都没执行；脚本改为 `node --test tests/*.test.mjs`，并删掉已失效的 `test:isolated`（直接传目录在当前 Node 上不可移植）。测试本身不共享状态，按文件独立进程运行即可。
- **测试里的 Windows 路径字面量**：`tests/registry.test.mjs` 用 `E:/...` 表示“绝对路径”，在 POSIX 上会被 `path.resolve` 解析成 `<cwd>/E:/...`，Ubuntu 两个 job 因此报错。改为用 `path.resolve()` 造平台绝对路径，并把登记表回读的期望值按 `normalizePath` 的 POSIX 形式构造。

## [0.4.1] - 2026-12-13

文档与贡献约定；运行期行为无变化，安装方式仍为
`github:techdomain-labs/dspack-loader#v0.4.1`。

### 文档

- **新增 [AGENTS.md](AGENTS.md)**：给后续贡献者（人和 agent）的提交约定——改了什么
  必须同步哪篇文档（文档地图）、每次行为变更都要进 `CHANGELOG.md` 的「待发布」、
  行为改动必须带测试、在 `Develop` 上提交、发版打 tag。README（中英）与
  [docs/README.md](docs/README.md) 的索引都已链接到它。
- **[docs/13-distribution.md](docs/13-distribution.md) 新增「让插件出现在插件市场」**：
  `dshmarket` 与 DSH 官方 Discover 都是登记制（前者由 `awesome-dsh-plugin` 的 PR
  收录，后者读索引 JSON 或 npm 条目），只发 GitHub 仓库不会被搜到。
- **CHANGELOG 按已发布的 tag 重整**：`v0.4.0` 段落补全了该 tag 实际包含的内容
  （命令输出弹窗、`dspack_status` 明细、安装教程），这些此前被错放在「未发布」。

## [0.4.0] - 2026-12-13

**首个公开发布**（GitHub `techdomain-labs/dspack-loader`，tag `v0.4.0`），同时
适配 DSH `0.3.0-rc.1`。

### 新增

- **命令输出弹窗**：`/dspack…`（含八个短形式与 `help`）跑完后，结果不再只在转录
  末尾显示——浏览器半边把它作为 `conversation.input.overlay` 的一条，浮在 composer
  卡片上沿，和 `/` 命令菜单同一个位置。数据来自客户端事件 `command/executed`
  （`ctx.on`），只在敲命令的那个标签页触发；`Esc`、点击弹窗外部、右上角 `×` 关闭，
  下一条 `/dspack` 命令替换上一条。宿主侧零改动，转录里的命令行记录照旧保留。见
  [docs/08-surface.md](docs/08-surface.md#输出可见性为什么有时执行了却看不到)。
- **`dspack_status` 列全五类能力**：`dspack_status` / `/dspack status` / 面板详情的
  正文过去只列 MCP servers 与 agents，skills、commands、hooks 只在计数里出现。
  现在按 `loaded:` 的顺序逐段列出 skills、MCP servers、agents、commands、hooks
  （hooks 带 matcher 时一并写出），再接 manifest 与诊断；面板的详情卡片也改为
  按内容展开，不再套 180px 的内部滚动条。见
  [docs/12-panel.md](docs/12-panel.md#调用记录)。

### 适配 DSH 0.3.0-rc.1

DSH 从 `0.2.1-rc.5` 升到 `0.3.0-rc.1` 后本插件**整包被跳过**：插件行仍在、`enabled`
仍是 true，但一行都没加载，`/dspack*` 命令与 `dspack_*` 工具全部消失。原因是
`engines.dsh` 还写着 `^0.2.1-rc.5`——`^0.2.1` 的上界是 `<0.3.0`，所以
`0.3.0-rc.1` 不被接受，启动时按 `incompatible-version` 拒绝，且不会自动修正。

- **版本要求**：`engines.dsh` 改为 `^0.3.0-rc.1`。预发布后缀必须写进范围：
  `^0.3.0` 会拒绝 `0.3.0-rc.1`，`^0.3.0-rc.1` 同时接受 `0.3.0-rc.1`、`0.3.0`
  和后续 `0.3.x`。
- **`ctx.tools.schemas()` 已移除**（`gate.js`、`lib/mcp.js`）：改用
  `ctx.tools.getAll()`，返回的仍是工具定义数组，按 `.name` 取名字。症状是
  `expose: session` 的 preset 注册失败——包状态停在 `partial`，诊断写着
  `agent.invalid: agent "<name>": preset registration failed:
  ctx.tools.schemas is not a function`。
- **`ctx.subagents.startActivation()` 规格拍平**（`lib/loader.js`）：`prompt`、
  `parent`、`maxDepth`、`agentPreset`、`agentOptions` 现在直接放在 spec 上，
  不再包在 `request` 里；`provider`、`label`、`signal`、`delivery`、`childId`
  的位置不变，`prompt` 仍是 content block 数组。不改的话 `dspack_delegate`
  与 `/dspack delegate` 会在启动子会话时抛错。
- **面板两条路由改为继承 GUI 的认证**：0.3.0 起 `webServer.register` 的路由默认要求
  认证，本插件沿用该默认——面板仍与 GUI 同源，浏览器带着登录 cookie 正常读写；
  无 cookie 的本地请求得到 401。0.2.1 时这两条路由没有鉴权，这一行为变化已记入
  [docs/12-panel.md](docs/12-panel.md)。
- 其余面在 0.3.0 上契约未变，已逐项核对：`commands.register`、`skills.registerProvider`、
  `tools.register/restrict/guard/get`、`userQuestions.ask`、`agentPresets.register/resolve`、
  `systemPrompt.section`、`subprocess.spawn/resolveExecutable`、`ctx.plugin(McpClient, …)`、
  `webServer.register`，以及 hook 事件（`tools/pre-execute` 等）与浏览器半边的
  `conversation.input.overlay` / `sidebar.panellist` / `main` 槽位、`command/executed`
  事件、`window.__ModuleLoader__` 协议。

### 变更

- **安装方式与仓库元信息**：`repository` / `homepage` / `bugs` 指向
  `github.com/techdomain-labs/dspack-loader`；README（中英）新增「从 Git 安装」
  完整流程——前置条件、`github:techdomain-labs/dspack-loader#v0.4.0` 的两种安装入口、
  成功判据、其他来源、升级/卸载对照与安装失败对照；补 CI 与 MIT 徽章。
- **开发分支改为 `Develop`**：删除 `main`，CI 只在 `Develop` 的推送与 PR 上触发。
- **包名改为 `@techdomain-ai/dspack-loader`**（原 `@local/dspack-loader`）。
  模块身份随包名一起改：`cordis.patch.yml` 的 patch 行、`lib/agents.js` 的
  `LOADER_PACKAGE`（`/gate` 子路径）、`lib/client.js` 的模块 id / `STYLE_ID` /
  `dataset.plugin` / `NS`。已安装的 profile 要把依赖名与 `dsh.profile.bundles`
  的条目一起改掉再重启，否则加载器解析不到模块。
- **仓库可直接作为 GitHub Bundle 安装**：去掉 `private`，补 `license` /
  `repository` / `homepage` / `bugs` / `keywords`；`.gitignore` 不再忽略
  `tests/`，测试随仓库走。
- **新增 `LICENSE`（MIT）、`SPEC.md`、`GLOSSARY.md`**：规范与术语随包分发；修正
  文档里指向包外和本机路径的链接。
- **新增 `.github/workflows/test.yml`**：Node 22/24 × Ubuntu/Windows 跑
  `npm test`。
- **`@deepseek-ai/dsh-mcp-client` 标为 optional peer**：pnpm 不会从公共注册表
  自动装一份，仍由 Harness 在运行期提供。

### 文档

- **仓库整理为独立项目根**（目录仍是 `dspack-loader/`）：仓库自带 `SPEC.md` /
  `GLOSSARY.md` / `docs/`，不再依赖上级工作区；原先放在工作区根的两份重复稿
  （旧版 `SPEC.md`、`GLOSSARY.md`）已删除。
- **新增 [docs/14-feasibility-analysis.md](docs/14-feasibility-analysis.md)**：从
  Desktop 0.2.1-rc.5 实机代码出发的可行性、加载逻辑与热生效分析（背景材料，非规范）。
- **[docs/13-distribution.md](docs/13-distribution.md)**：把加载器分发给别人的完整
  说明——四条投递路线（本地目录 / tarball / Git / npm）、GitHub 开源仓库要求与
  发版流程、发 npm 时改名会牵动的四处模块身份、对方环境与兼容性、装完的验收
  步骤、常见失败。
- README（中英）补上 **Install**（GitHub / tgz / 目录）、升级规则、安全提示与
  许可证；docs 索引补上 12、13、SPEC、GLOSSARY。

## [0.3.0] - 2026-11-08

### 新增

- **Web GUI 侧边栏面板**：新增浏览器半边 `lib/client.js`（`package.json` 声明
  `exports['./client']` 与 `dsh.client`）。它注册一个 `sidebar.panellist` 行
  （id `dspack`，标签 `dspack-loader`，与「自动化任务」「SSH」同层）和一个
  `main` 面板：列出每个已登记包的状态、路径、授权胶囊、已加载计数、诊断，以及
  登记表路径。
- **面板内可执行七个操作**：卡片上有「详情 / 重扫 / 禁用（未启用时是「启用」）/
  删除」，标题栏有「登记包 / 全部重扫 / 刷新」。
  - **登记**是两步弹窗：填写目录 → 检查（宿主 `inspectPack`，只解析不登记）→
    看到预览与 diff → 勾选六项能力 → 登记（`registerPack`，记录
    `grantedBy: "web-panel"`）。默认勾选沿用已有授权，空勾选回落到原授权。
  - **删除**是确认弹窗，确认后 `forgetPack` 卸载并删记录，磁盘目录不动。
  - 结果文案与命令面同源（复用 `renderStatus` / `renderRescan` /
    `setEnabled().text` / `registrationText`）。
- **调用记录重做视觉**：每条记录是一张独立小卡片（状态圆点 + 动作胶囊 + 目标 +
  右对齐时间 + 分隔线 + 等宽正文），成功/失败用配色区分，失败整卡转错误色；
  不再是一段连续文本堆在一起。
- **`lib/web.js`**：宿主侧两个精确路由。`GET /dspack/packs` 提供面板数据；
  `POST /dspack/action` 执行 `status` / `rescan` / `enable` / `disable` /
  `inspect` / `add` / `remove` 并返回动作结果加最新列表。两者都通过
  `ctx.inject(['webServer'], …)` 可选注册，headless / CLI 组合照旧只有模型工具与
  命令面。动作白名单之外一律 400，非面板请求 415，跨源调用因需要预检而无法到达。
- **`lib/loader.js`** 拆出三个可复用入口：`applyPack`（登记尾部逻辑，供命令与
  面板共用）、`inspectPack` / `registerPack`（面板的检查与登记）、
  `forgetPack`（卸载并删记录，供 `/dspack-remove` 确认后与面板确认后共用）。
- **`tests/client.test.mjs`**：在 vm 沙箱里执行 `lib/client.js`，校验 bundle
  id、`inject`、两个槽位注册、侧栏标签与图标、四个卡片按钮、禁用包的启用按钮、
  调用记录卡片渲染、两个弹窗的文案，以及已就绪 / 空 / 出错三种状态。
- **`tests/web.test.mjs`**：校验 payload 形状、GET / HEAD / 405 / 500 分支，以及
  动作路由的 415 / 400 / 七个动作 / 失败动作。
- **`tests/loader.test.mjs`**：覆盖 `inspectPack` 不改状态、`registerPack` 按给定
  授权登记并记录授权来源、重复登记回落原授权、`forgetPack` 卸载并持久化。
- **[docs/12-panel.md](docs/12-panel.md)**：面板完整文档——入口、结构、登记/删除
  弹窗、调用记录、七个动作对照、两条路由的请求响应形状、安全模型、生效方式、
  排错表、加操作的步骤。

### 修复

- **空参数被当成 packId**：命令参数现在一律 `trim`。此前在 `/` 菜单里选中
  `/dspack-rescan` 后，输入框会留下一个尾随空格，`" "` 被当成 packId，于是报
  `no dspack pack with id " "` ——看起来像“这个命令不能用了”。同一个修复也让
  `/dspack-status`、`-enable`、`-disable`、`-add`、`-remove` 容忍多余空白
  （引号内的路径空格不受影响）。回归用例在 `tests/commands.test.mjs`。

### 变更

- **放弃“工具卡片常显”方案**：一度用 `tool.call.toolview` 给四个 `dspack_*`
  注册常显视图，实测在 GUI 里没有生效（工具行仍是内核默认的通用收起样式），
  且即便生效也要先找到折叠行才看得见。已移除，改为上面的侧边栏面板；工具行
  恢复内核默认行为。
- **示例包位置**：`samples/acme-review` 移入本包目录，改为
  [`examples/acme-review`](examples/acme-review/README.md)；README 与
  `docs/` 内的相对链接、示例里的 `/dspack add` 路径同步更新。

## [0.2.0] - 2026-11-08

这一版完成了 [docs/11-gaps.md](docs/11-gaps.md) 中除设置页 UI 外的
A 类缺口，并补上了可回归的测试套件、本修改记录和面向使用的 README。

### 新增

- **跨包同名 skill 冲突检测**（A1）：按登记顺序，后加载包的冲突 skill
  不进入 catalog；`dspack_list` / `dspack_status` 出现
  `capability.conflict`，message 同时点名两个包与占用者路径。卸载先加载的包
  后，后加载包再 `rescan` 即可发布该 skill。
- **`pack.id-conflict` 诊断**（A2）：包 id 与已登记包冲突时，记录一条
  warning，包含原 id、加路径 hash 后的新 id 和占用者路径；不再只静默改 id，
  也不再在 `/dspack-add` 中直接抛错。
- **再次 `/dspack-add` 的差异展示**（A3）：信任弹窗新增
  `Changes since the previous registration:` 段，列出新增/移除的 skill、
  MCP server、agent、command、hook，以及旧指纹 → 新指纹；无变化时明确写
  `no changes`。再次授权时，空选择默认保留原有授权，不会静默收回。
- **`/dspack enable` / `/dspack disable`**（A4）：新增
  `/dspack-enable <packId>`、`/dspack-disable <packId>` 及 `/dspack` 子命令。
  禁用立即卸载全部能力并保留记录、授权与指纹；启用重新加载。
- **`meta.icon` 展示**（A5）：`dspack_list`、`dspack_status`、
  `/dspack-list`、`/dspack-status` 与 `/dspack-add` 预览显示 icon 路径及
  `present` / `missing`；越界或缺失记 warning。
- **`engines.dsh` 兼容性声明**（A6）：`package.json` 声明
  `engines.dsh: ^0.2.1-rc.5`，由 DSH 的插件兼容性检查在安装/激活前拦截；
  升级步骤写入 [docs/07-trust-and-registry.md](docs/07-trust-and-registry.md)。
- **`tests/` 测试套件**（A8）：64 个 `node:test` 用例，覆盖 manifest 与
  路径越界、指纹稳定性与漂移、packId 规则、命令模板渲染、agent 解析与
  preset 行生成、hook 配置校验与决策映射、MCP 配置解析、registry 恢复、
  跨包冲突、id 冲突、enable/disable、re-add 差异、icon 展示。
  运行：`npm test`（或 `node --test --test-isolation=none "tests/*.test.mjs"`）。
- **`lib/diff.js`**：把“包声明的能力面快照 / 差异 / 文本渲染”独立成模块，
  供再次登记与测试复用。

### 修复

- **可选能力文件不存在被误判为路径越界**：`plugin.json` 不带
  `com.deepseek.dsh/manifest.json` 时，默认的
  `com.deepseek.dsh/hooks/hooks.json` 会被报成
  `capability.invalid: path escapes the pack root`，使包状态变成 `partial`。
  现在 `resolveInside(..., { mustExist: false })` 会解析最近的已存在祖先，
  缺失的可选文件不再产生假越界。
- **短路径/符号链接下的重复登记**：`/dspack-add` 之前用
  `path.resolve()` 后的字符串与记录中的 realpath 比较；在 Windows 8.3
  短路径或 junction 下会被当成新包，从而给同一目录分配第二个 id。现在先
  realpath 再比较与解析。
- **损坏 registry 的备份**：JSON 无法解析时，文档承诺备份为
  `registry.json.corrupt-<ts>`，但旧实现只在“能解析、结构不对”时备份。
  现在两种损坏都会备份，并在诊断中给出备份路径。
- **`resolveInside` 的缺失路径解析**：支持多级尚不存在的目录，避免
  “父目录不存在”被当成越界。

### 文档

- `README.md` / `README.zh.md` 重写为**用法优先**：登记、查看、使用、
  更新、禁用、移除、委派，以及“下一步读哪篇文档”；实现细节移到 `docs/`。
- 新增本 `CHANGELOG.md`。
- `docs/11-gaps.md` 从“待办清单”更新为“状态与证据”：A1–A6、A8 标记完成
  并给测试证据；A7（设置页 UI）保留为独立前端工作；B 类逐项标注自动化覆盖
  与仍需人工 GUI 验证的部分。
- 更新 `docs/README.md`、`02-skills.md`、`07-trust-and-registry.md`、
  `08-surface.md`、`01-architecture.md`、`09-troubleshooting.md` 以匹配
  新命令、诊断、icon 与 `engines.dsh`。

### 未完成

- **A7 设置页 UI**：仍需前端工作。当前所有管理操作通过 `/dspack*` 与
  `dspack_*` 完成；规范 §10 本身把设置页列为延期项。

## [0.1.0] - 2026-11-06

首个可用版本：加载器管理面，以及 skills / MCP / agents / commands / hooks
五类能力的注册、信任指纹、启动对账、`dspack_*` 工具与 `/dspack*` 命令。
验证状态见当时的 [docs/11-gaps.md](docs/11-gaps.md)。
