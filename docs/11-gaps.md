# 11 · 缺口与验证状态

> 本文件跟踪**当前实现**相对规范
> [`SPEC.md`](../SPEC.md) 的缺口和验证证据，不是规范本身。
> 规范逐能力说明见 [docs/](README.md)，版本变更见
> [../CHANGELOG.md](../CHANGELOG.md)。
>
> 基线：DSH **0.2.1-rc.5**（Desktop，profile `desktop`，Windows），
> `@techdomain-ai/dspack-loader` **0.3.0**。

## 结论

上一版列出的 A1–A8 中，A1–A6 与 A8 已落地，A7（设置页 UI）仍作为独立前端
工作延期。B 类“已实现未实测”中，纯逻辑与多包行为已由 `tests/` 覆盖；真实 GUI、
live 传输、真实子进程与 POSIX 行为仍需人工验收。

| 类别 | 数量 | 状态 |
|---|---|---|
| **A. 代码缺口** | 8 | 7 项完成（A1–A6、A8），1 项延期（A7） |
| **B. 验证缺口** | 12 | 配置/决策/多包行为有自动化覆盖；GUI、live 传输、POSIX 仍需人工 |
| **C. 刻意偏差** | 9 | 全部已文档化 |
| **D. 规范延期/不做** | 8 | 与 SPEC §10 一致，不算缺口 |
| **F. 文档核对新发现** | 2 | 2026-12-16 对照 DSH 0.3.0-rc.1 发现；只改文档，未改运行时代码 |

验证命令：

```text
cd dspack-loader
npm test        # 64 个 node:test 用例，不需要启动 Harness
```

## A. 代码缺口

### A1 · 跨包同名 skill 冲突检测 —— ✅ 完成（0.2.0）

- **实现**：`lib/skills.js` 的 `resolveSkillConflicts()` 做纯判定；
  `lib/loader.js` 的 `loadSkills()` / `skillConflictsFor()` 按**登记顺序**
  收集更早包的已发布 skill 名，后加载包的冲突项不进入 Provider 的
  `list()`/`get()`，并记录 `capability.conflict` warning（点名两个包与占用者路径）。
- **行为**：卸载先加载的包后，对后加载包 `rescan`，同名 skill 重新发布。
- **测试**：`tests/skills.test.mjs`（纯判定与 Provider 过滤）、
  `tests/loader.test.mjs`（两包并存、诊断、卸载后恢复）。
- **证据**：`dspack_status beta` 出现
  `warning: capability.conflict: skill "shared" is already provided by pack alpha (…); this pack's declaration is not loaded`。

### A2 · `pack.id-conflict` 诊断码 —— ✅ 完成（0.2.0）

- **实现**：`lib/manifest.js` 的 `resolvePackId()` 返回冲突信息；
  `parsePack()` 记录 `pack.id-conflict` warning，message 含原 id、加
  `-<path sha256 前4>` 后的新 id、占用者路径。`/dspack-add` 不再在冲突时抛错。
- **测试**：`tests/manifest.test.mjs`（`resolvePackId` 与 `parsePack` 诊断）、
  `tests/loader.test.mjs`（启动对账后诊断仍可见）。

### A3 · 重新 `/dspack-add` 的差异展示 —— ✅ 完成（0.2.0）

- **实现**：新增 `lib/diff.js`（`collectSurface` / `diffSurfaces` /
  `formatSurfaceDiff` / `formatCapabilityChange`）。`reconcile` 在每次成功解析后
  保存声明快照；`addPack` 用上次快照与当前声明对比，把差异放进信任弹窗，并在
  结果里给出 `grants changed: …`。空选择保留原授权。
- **测试**：`tests/diff.test.mjs`（新增/移除/指纹/无变化）、
  `tests/loader.test.mjs`（真实 re-add 流程与授权保留）。

### A4 · `enabled: false` 的开关入口 —— ✅ 完成（0.2.0）

- **实现**：`DspackManager.setEnabled()`；命令 `/dspack enable|disable`
  与短形式 `/dspack-enable|disable`。禁用立即卸载全部能力并保留记录、授权与
  指纹；启用重新对账。仍不提供模型工具（变更授权面只对人类开放）。
- **测试**：`tests/loader.test.mjs`（卸载、状态、计数、registry 落盘、重新加载、
  重复操作幂等）。

### A5 · `meta.icon` 使用 —— ✅ 完成（0.2.0，文本面）

- **实现**：`parsePack` 解析 `meta.icon`，在包根内解析绝对路径并检查存在性；
  越界/缺失记 warning。`dspack_list` / `dspack_status` / `/dspack-list` /
  `/dspack-status` / `/dspack-add` 预览显示 `icon: <path> (present|missing)`。
- **未做**：真正的图片渲染依赖设置页 UI（A7），当前只给文本路径。
- **测试**：`tests/manifest.test.mjs`（存在/缺失/越界）、
  `tests/loader.test.mjs`（列表、状态与工具渲染）。

### A6 · `engines.dsh` 版本约束与升级流程 —— ✅ 完成（0.2.0）

- **实现**：`package.json` 声明 `"engines": { "dsh": "^0.2.1-rc.5",
  "node": ">=22.8.0" }`。DSH 的插件兼容性检查在安装/激活前读取
  `engines.dsh`；不满足时拒绝激活并给出未满足项，不会运行期才报错。
- **文档**：升级步骤（替换目录 → 禁用/启用或重启 → `/dspack list` →
  按状态重新 add）见
  [07-trust-and-registry.md](07-trust-and-registry.md#兼容性与升级)。
- **测试**：`tests/package.test.mjs`（范围、入口、脚本）。

### A7 · 设置页 UI —— ⏳ 部分完成（0.3.0 侧边栏面板）

- **规范**：§10 明确把设置页列为延期项，v1 用命令 + 工具。
- **现状（0.3.0 起）**：左侧栏 **dspack-loader** 面板补上了「包列表（状态/计数/
  授权/诊断）+ 单包详情 + rescan + enable/disable + 登记 + 删除」。登记是两步
  弹窗（`inspect` 先给预览与默认授权，再勾选提交），删除有确认框；面板授权记
  `grantedBy: "web-panel"`。见 [12-panel.md](12-panel.md)。
  剩下的差距：仍然没有**设置页内**的入口，也没有在面板里渲染 icon 图像。
- **为什么不是设置页**：DSH 的设置页是独立 client plugin，本项目没有前端构建链；
  面板是手写的 factory-form bundle，只注册两个既有槽位（`sidebar.panellist`、
  `main`），不引入构建产物。
- **验收标准（留给后续）**：设置页里的包列表（含 icon 图像）、能力开关（改授权
  而不重新登记）。
- **当前替代**：面板 + `/dspack list`、`/dspack status <packId>`，以及模型侧的
  `dspack_list` / `dspack_status`。

### A8 · 可回归的测试套件 —— ✅ 完成（0.2.0）

- **实现**：`tests/` 下 64 个 `node:test` 用例 + 假 Host 上下文；`npm test`
  一条命令跑完，不需要 DSH 安装、网络或真实子进程。
- **覆盖**：manifest 解析与路径越界、指纹稳定性/漂移、packId 规则与
  `pack.id-conflict`、命令模板渲染、agent 解析与 preset 行、hook 配置与决策、
  MCP 配置、registry 恢复、跨包 skill 冲突、enable/disable、re-add 差异、
  icon 展示、`engines.dsh`。
- **入口**：[../tests/README.md](../tests/README.md)。
- **限制**：不覆盖真实 GUI、live MCP 传输、hook 子进程与 POSIX shell；
  这些仍在 B 类。

---

## B. 已实现但未实测

“自动化”指 `tests/` 已覆盖的纯逻辑/假上下文部分；“仍需人工”是真实 Harness
或真实操作系统行为。

| 项 | 自动化覆盖 | 仍需人工验证（验收判据） |
|---|---|---|
| B1 MCP `streamable-http` | `tests/mcp.test.mjs` 覆盖 `mcp.json` 解析、trust、`serverName` | 起真实 HTTP MCP server，授权 `mcp-http`，工具以 `mcp__<pack>__<name>__*` 出现并可调用 |
| B2 hook `decision: "ask"` | `tests/hooks.test.mjs` 覆盖 `mapPre` → `ask` | 真实审批弹窗：允许/拒绝两条分支 |
| B3 hook 超时 → `onError` | `tests/hooks.test.mjs` 覆盖失败到 deny/allow 的映射 | 故意慢脚本 > `timeoutSec`，reason 含 `timed out` |
| B4 stdout 非 JSON / 超 64 KiB | `tests/hooks.test.mjs` 覆盖 `onError` 映射 | 真实子进程输出坏 JSON / 超大输出，错误可读 |
| B5 `tools/post-execute` 的 `block` | `tests/hooks.test.mjs` 覆盖 `mapPost` | post hook 返回 block，工具结果被 feedback 替换 |
| B6 观察型 hook | 配置解析已覆盖 | 临时写文件后触发 `session/created` 等事件，确认不阻塞 |
| B7 `/dspack-remove` 全流程 | `tests/loader.test.mjs` 覆盖 manager 层卸载与删记录 | GUI 确认框 → MCP 子进程关闭、技能/工具/命令/预设消失、`dspack_list` 为空 |
| B8 会话 preset 在选择器中可选 | `tests/agents.test.mjs` 覆盖 preset 行与 gate | 新建会话出现 `reviewer`；选中后系统提示与工具表正确 |
| B9 `/review` 实际执行 | `tests/commands.test.mjs` 覆盖模板渲染 | 真实会话出现新的用户消息，`$ARGUMENTS` 已替换 |
| B10 多包并存与失败隔离 | `tests/loader.test.mjs` 覆盖冲突、id 冲突、失败隔离 | 坏包 `failed` 不影响好包；命令冲突后者不注册 |
| B11 非 Windows 路径 | 无（本机只有 Windows） | POSIX 下 hook 用 `bash -c`，路径分隔符/realpath/`$DSH_HOME` 正常 |
| B12 `model` 字段的 route 预检 | 无（见 C7） | 当前仍留待子会话第一次请求报错；未来可做加载期探测 |
| B13 侧边栏面板 | `tests/client.test.mjs` 覆盖槽位注册、卡片按钮、记录渲染与两个弹窗；`tests/web.test.mjs` 覆盖两条路由的状态码与七个动作；`tests/loader.test.mjs` 覆盖 `inspectPack` / `registerPack` / `forgetPack` | 真实 GUI：左侧栏出现 **dspack-loader** 行；「登记包」→ 检查示例包 → 勾选 `hooks` 登记成功且 `dspack_status` 显示 `by web-panel`；「删除」确认后卡片消失；「禁用」后卡片转灰、按钮变「启用」；每条调用的记录是独立卡片、失败转红；详见 [12-panel.md](12-panel.md) |
| B14 命令输出弹窗 | `tests/client.test.mjs` 覆盖 `conversation.input.overlay` 注册、`command/executed` 过滤（只认 `/dspack…`）、按会话隔离、标题/正文拆分、错误配色与关闭 | 真实 GUI：敲 `/dspack list` → 卡片浮在输入框上沿（不是转录末尾）；`Esc` / 点外部 / `×` 都能关；换个会话不串台；刷新页面后弹窗消失、转录里那行记录仍在 |
| B15 续聊与冷恢复 | `tests/delegation.test.mjs` 用假 ctx 覆盖 `sendMessage` 参数与归属校验、`listDescendants` 过滤、`source: 'resume'` 重新注入 | 真实 DSH：`dspack_delegate` 结束后用同一 `subagentId` 调 `dspack_send_message` 收到续聊回复；重启 DSH 后再发仍能冷恢复，正文与工具限制仍在；再次 `dspack_delegate` 得到不同的 id |

## C. 刻意偏差（不是缺口，已文档化）

| # | 偏差 | 原因 | 记录位置 |
|---|---|---|---|
| C1 | skill Provider 返回 `complete: true`（规范写 `false`） | 本机 Harness 只对完整快照发布 catalog | [02-skills.md](02-skills.md) |
| C3 | 会话 preset 的工具裁剪用独立模块 `gate.js` 挂载 | 避免 HMR 重启；deny 名单只从无作用域全局视图计算 | [01-architecture.md](01-architecture.md) |
| C4 | MCP 用 `ctx.plugin` 而非 `ctx.loader.create` | 避免无主条目导致插件切换必须重启 | [03-mcp.md](03-mcp.md) |
| C5 | 省略 plan-mode 组 | 规范要求默认工具集排除 plan mode | [04-agents.md](04-agents.md) |
| C6 | `session/created` 无 `source`；`agent/turn-stopping` 无 `step` | 本机事件不提供该事实 | [06-hooks.md](06-hooks.md) |
| C7 | `model` 不做 route 预检 | 需要 llm 服务探测，当前留给运行期报错 | 本文 B12 |
| C8 | skill 冲突按**登记顺序**判定（先加载者胜） | 与 SPEC §5.1 一致，并让 rescan 结果确定 | [02-skills.md](02-skills.md#跨包同名冲突) |
| C9 | re-add 差异对比的是上次成功解析的**声明快照** | 对比磁盘当前内容等于“没有差异” | [07-trust-and-registry.md](07-trust-and-registry.md) |
| C10 | 只支持 DSH `^0.3.0-rc.1`，不再兼容 `0.2.x` | 0.3.0 拍平了 `subagents.startActivation` 的 spec 并移除了 `tools.schemas()`；同一份代码无法同时跑两个版本 | [CHANGELOG](../CHANGELOG.md) 0.4.0 |

## D. 规范明确延期/不做（对照，确认没漏）

| 项 | 规范位置 | 现状 |
|---|---|---|
| 常驻文件监听 | §10 | 未做（启动对账 + 手动 rescan） |
| 指纹拆分（执行面/内容面） | §10 | 单一指纹 |
| hook 的 content/value 改写 | §10 | 未做 |
| `turn-stopping` 的 continue | §10 | 未做（只观察） |
| `subagents/start\|end` 事件 | §10 | 未做 |
| per-agent skills / MCP | §10 | 未做（全局） |
| 市场 / registry | §10 | 未做 |
| 外部专属格式 importer、宿主进程内代码入口、装进 profile | §1.2 | 未做（明确不做） |

## E. 建议顺序（剩余项）

| 优先级 | 项 | 理由 | 预估 |
|---|---|---|---|
| P0 | B1 live HTTP MCP 验证 | 唯一没有真实传输证据的执行面分支 | M |
| P0 | B2–B6 hook 真实子进程验收 | 配置/映射已有单测，缺口在真实进程与审批 | M |
| P1 | B7–B10 真实 GUI 走查 | 端到端验收清单剩余项 | S |
| P1 | B11 POSIX 验证 | 路径与 shell 分支完全未跑过 | S–M |
| P2 | B12 `model` route 预检 | 改善首次委派失败的可读性 | M |
| P3 | A7 设置页 UI | 独立前端工程，规范本身延期 | L |

## F. 文档核对新发现（2026-12-16）

以下两项是补充 Agent 文档时按 DSH `0.3.0-rc.1` 的包契约逐项对照得到的当前实现
偏差；本次只如实记录，没有修改运行时代码。

| # | 偏差 | 后果 | 记录位置 |
|---|---|---|---|
| F1 | `lib/agents.js` 的 `TOOL_NAMES` 与 DSH `0.3.0-rc.1` 实际工具名漂移：`fs` 少了 `apply_patch` / `read_image`，`schedule` 仍是 `schedule_delete` / `schedule_update`，漏了 `schedule_view` / `schedule_edit` | session preset 自己挂整个插件行，gate 的 deny 名单只来自无作用域全局视图、不含这些行的工具名，所以它们通常不受影响；`expose: subagent` 显式 `tools` 的 `restrict({ allow })` 会漏掉未映射的真实工具（`[fs]` 少 `apply_patch` / `read_image`，`[schedule]` 只剩 `schedule_create` / `schedule_list`） | [04-agents.md](04-agents.md) 第 7 节 |
| F2 | `expose: subagent` 只在 `tools` **显式声明**时才进入收口：`restrict` 仅在筛选后的 allow 非空时调用，`guard` 在显式 `tools` 时总是安装；省略 `tools` 时 `injectChild()` 在裁剪前直接返回。`startActivation({ maxDepth: 1 })` 是本次创建 child 的深度检查，不是子会话后续调用的持久限制：继承的 `subagent` / `subagent_fork` 按自己的配置或 Host `subagent.maxDepth`（默认 1，可调高）判断，`workflow` 的 DSH 0.3.0-rc.1 启动路径不传 `maxDepth`、不受它限制 | 省略 `tools` 时子代理会继承父组合工具：`subagent` / `subagent_fork` 在深度上限仍为默认 1 时拒绝继续，但 Host 调高后可继续；`workflow` 即使保持默认也能从 depth 1 启动更深的子会话。`dspack_delegate` 每次由加载器传 `maxDepth: 1`，所以在子会话中会被拒绝。显式 `tools` 且 `restrict` 成功时四个委派工具已被遮住，guard 是 allow 为空/调用异常时的补充拒绝，不是 `restrict` 的唯一替代 | [04-agents.md](04-agents.md) 第 5 节 |

---

## 附：验证覆盖

环境：Windows，DSH 0.2.1-rc.5，profile `desktop`，示例包
[`examples/acme-review`](../examples/acme-review/README.md)。

### 自动化（0.2.0，`npm test`）

| 面 | 覆盖 |
|---|---|
| 加载器 | manifest/路径越界/指纹、packId 与 id 冲突、跨包 skill 冲突、enable/disable、re-add 差异、icon、registry 恢复 |
| skills | 发现、校验、包内重名、跨包遮蔽、Provider 过滤 |
| MCP | stdio / streamable-http / SSE 解析、trust、cwd 越界、serverName 截断 |
| agents | frontmatter、抽象工具、preset 行、gate allow、shell 平台分支 |
| commands | 文件校验、`$ARGUMENTS`/`$1`/`$$`、注册与 follow-up |
| hooks | 事件/匹配/超时/`cwd`/`onError` 校验、pre/post 聚合与决策映射 |
| 包元数据 | `engines.dsh`、exports、测试脚本 |

### 人工实测（沿用 0.1.0 证据，0.2.0 未改变这些路径）

| 能力 | 已验证 |
|---|---|
| 加载器 | 空 registry 启动；`/dspack add` 信任弹窗；启动对账恢复；rescan；`needs-review` 降级与恢复；插件禁用/启用 |
| skills | catalog 发布（`acme-code-review`、`acme-triage`）；`skill` 工具加载正文 |
| MCP | stdio 连接；`mcp__acme-review__echo__echo` / `__word_count` 调用；卸载后工具消失 |
| agents | 委派 `fixer`（subagent）→ `FIXER_OK`；委派 `reviewer`（session）→ `REVIEWER_OK` / `PRESET_GATE_OK`；工具白名单无泄漏 |
| commands | 注册与 `loaded: 1 commands`；`/dspack` 分发器与命令渲染 |
| hooks | `tools/pre-execute` deny（`rm -rf`）与 allow（普通命令） |
| 工具 | `dspack_list` / `dspack_status` / `dspack_rescan` / `dspack_delegate` 的输出与错误处理 |
