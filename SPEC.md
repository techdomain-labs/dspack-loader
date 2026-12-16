# dspack 规范草案 v0.1

> 状态：设计定稿（2026-11-08）；P0–P4 已由本仓库的 `dspack-loader` v0.1.0 实现（见 [README.md](README.md)）。
> 适用：本机 DSH **0.3.0-rc.1**（Desktop，profile `desktop`）。
> 术语以 [GLOSSARY.md](GLOSSARY.md) 为准。
>
> dspack = 一个按本规范组织的目录（能力包）+ 一个安装在 DSH 里的加载器。
> 它**不是** DSH 插件（plugin）、**不是** bundle、**不是** profile、**不是** Agent Preset；
> 它借用这些 DSH 机制，但对外只叫 dspack。

---

## 1. 范围与边界

### 1.1 做什么

- 从 dspack 目录读取五类能力，注册进 DSH：**skills、MCP、agents、commands、hooks**。
- 公共子集（`plugin.json` + `skills/` + `mcp.json`）零改动直载。
- DSH 专属能力写在 `com.deepseek.dsh/`，按本规范定义。
- 首次登记需人工信任；启动时对账；运行中手动 rescan；卸载即整包撤销。

### 1.2 不做什么

- 不解析、不修改、不回写其他 Agent 的专属格式（`.codex-plugin/`、`.claude-plugin/`、`com.github.copilot/`、`codex-plugins/`、`claude-plugins/`）。
- 不把 dspack 安装进 DSH profile（不 `pnpm add`、不改 `dsh.profile.bundles`）。
- 不允许 dspack 携带**宿主进程内**代码入口；可执行逻辑只能以子进程形式存在（MCP server、hook 脚本）或作为独立 DSH 插件安装。
- 不做 Codex/Copilot 运行时仿真。
- 不提供沙箱；信任边界只决定"挂不挂"。

### 1.3 实现顺序（规范一次定义，运行时分期）

| 阶段 | 运行时实现 |
|---|---|
| P0 | 加载器骨架、登记记录、信任、启动对账、`list/status/rescan`、`/dspack-*` 命令 |
| P1 | skills + MCP |
| P2 | agents（会话模式 + 子代理模式 + `dspack_delegate`） |
| P3 | commands |
| P4 | hooks |

---

## 2. 目录布局

```text
acme-review/                          # 包根
├── plugin.json                       # 必需：Agent Plugins 1.0 根清单
├── icon.svg                          # 可选：展示图标（meta.icon 指向也可）
├── skills/                           # 公共子集
│   └── code-review/
│       └── SKILL.md
├── mcp.json                          # 公共子集
└── com.deepseek.dsh/                 # DSH 原生段（可选）
    ├── manifest.json                 # 可选
    ├── agents/
    │   └── reviewer.agent.md
    ├── commands/
    │   └── review.md
    └── hooks/
        ├── hooks.json
        └── pre-tool.py
```

约定：

- 能力目录**只扫一层**，不递归，不支持 glob。
- 所有能力路径默认值如上；`manifest.capabilities` 可覆盖路径或关闭能力。
- 覆盖路径必须是包内相对路径；解析后（realpath）必须仍在包根内，禁止 `..` 逃逸。
- 不认识的目录/文件一律忽略；`com.deepseek.dsh/` 下的 `README.md` 之类不会被当成能力。

---

## 3. 根清单 `plugin.json`

- 遵循 Agent Plugins 1.0 的封闭 schema：`$schema` + `name`。
- dspack 的硬性要求：**`name` 必填**；`$schema` 缺失只告警，不拒绝。
- 其余字段（`version`、`description`、`author`、`license`、`keywords` 等）接受但不参与 DSH 行为。
- 根清单**不承载 DSH 能力声明**；DSH 专属字段只写在 `com.deepseek.dsh/manifest.json`。

包 id（`packId`）：

1. 取 `plugin.json.name`，小写化；
2. 非 `[a-z0-9-]` 字符替换为 `-`，折叠连续 `-`，去首尾 `-`；
3. 与已登记包冲突时追加 `-<path 的 sha256 前 4 位>`；
4. `packId` 用于诊断前缀、preset id、MCP `serverName` 前缀、hook 环境变量。

---

## 4. DSH 原生段清单 `com.deepseek.dsh/manifest.json`

```json
{
  "schemaVersion": 1,
  "capabilities": {
    "skills":   { "enabled": true,  "paths": ["./skills"] },
    "mcp":      { "enabled": true,  "path": "./mcp.json" },
    "agents":   { "enabled": true,  "paths": ["./com.deepseek.dsh/agents"] },
    "commands": { "enabled": true,  "paths": ["./com.deepseek.dsh/commands"] },
    "hooks":    { "enabled": true,  "path": "./com.deepseek.dsh/hooks/hooks.json" }
  },
  "meta": {
    "title": "Acme Review",
    "description": "Code review capabilities",
    "icon": "./icon.svg"
  },
  "trustFiles": ["./scripts/pre-tool.py"]
}
```

规则：

- manifest 可选。缺失时全部按默认路径、全部能力开启（受信任开关约束）。
- 存在时 `schemaVersion` 必填；加载器只接受 `1`，更高主版本拒绝并给诊断。
- `capabilities` 各键可选；`enabled: false` 等同于不加载该能力。
- `paths` 为字符串数组（v1 每能力一个目录/文件），相对包根；`path` 为单文件。
- `meta` 只用于列表与诊断展示；缺失时回退到 `plugin.json` 的 `name`/`description`。
- `trustFiles` 是提供"执行面脚本"的额外文件列表（必须位于包内），纳入指纹。
- 未知字段告警忽略。

---

## 5. 能力

### 5.1 Skills（公共子集）

发现：

- `<skillsRoot>/<name>/SKILL.md` 或 `<skillsRoot>/<name>.md`；
- 只扫一层；`name` 必须 kebab-case（`^[a-z0-9]+(?:-[a-z0-9]+)*$`）；
- frontmatter 必须含 `name`、`description`；`whenToUse`、`metadata`、`disable-model-invocation`、`user-invocable` 可选。

DSH 映射：

- 每个 dspack 注册一个 Skill Provider：`name = "dspack:<packId>"`。
- rank = **300**（custom）；低于项目根（100/200），高于 user（400/500）与 bundled（600）。
- `list()` 每次重扫目录并返回 `{ candidates, complete: true }`（不可缓存，保证正文/新增文件在下一次 pre-step 可见）。
  注：本机 0.2.1-rc.5 的 `dsh-tool-skill` 只对 `complete: true` 的快照发布目录，
  返回 `false` 会让 dspack skills 永不进入 `<available_skills>`；新鲜度由“每次 list
  重扫”保证，与 `complete` 无关。
- `get(candidate)` 调用时现读 `SKILL.md` 正文。
- 候选的 `resourceBase` 指向 skill 目录；`locator` 指向 `SKILL.md`。

约束与冲突：

- 同名 skill 在两个 dspack 中声明：**后加载者的该 skill 不加载**，诊断点名双方；包内同名直接报错。
- Skills 目录是 **profile 全局**的：所有 agent 看到同一份合并目录；不支持 per-agent 过滤（v1）。
- `disable-model-invocation: true` 的 skill 不进入模型目录；`user-invocable: false` 不进入用户命令。

### 5.2 MCP（公共子集）

`mcp.json`：

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
  "mcpServers": {
    "github": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_TOKEN": "..." }
    },
    "web": {
      "type": "streamable-http",
      "url": "http://localhost:3000/mcp",
      "headers": { "Authorization": "Bearer ..." }
    }
  }
}
```

映射：

- 一台 server = 一个 `dsh-mcp-client` 实例（`ctx.plugin(McpClient, config)`）。
- 传输：`stdio`（`command`/`args`/`env`/`cwd`）与 `streamable-http`（`url`/`headers`）。
- **不支持 SSE**：`type: "sse"` 给 `mcp.transport-unsupported` 诊断并跳过该 server。
- `serverName = "<packId>__<name>"`，必须满足 `[A-Za-z0-9_-]{1,32}`；超长时截断并追加 hash。
- 最终工具名由 DSH 生成为 `mcp__<serverName>__<rawTool>`。
- 启动即连接（`failOnStartupError: false`）；工具列表变化由官方 client 处理；单 server 失败不影响其他 server/能力。
- 卸载 = dispose fiber（关闭 transport、终止 stdio 子进程、注销工具）。

信任：`mcp-http` 与 `mcp-stdio` 分开授权；默认 HTTP 开、stdio 关。

### 5.3 Agents（DSH 原生）

文件：`com.deepseek.dsh/agents/<name>.agent.md`，`name` 必须等于文件名去 `.agent.md`。

```markdown
---
name: reviewer
description: Review code changes for defects and missing tests.
model:
  provider: deepseek-official      # 可选；省略继承父会话
  model: deepseek-flash            # 可选；省略继承父会话
  reasoning-effort: high           # 可选
tools: [fs, fs_search, shell, todo, ask_user, skill, mcp]
expose: subagent                   # 可选；session | subagent，默认 subagent
---

You are a code reviewer.

1. Inspect the diff and related source files.
2. Check assertions, edge cases, project conventions.
3. Report defects with file:line and a concrete fix.
```

字段：

| 字段 | 必填 | 规则 |
|---|---|---|
| `name` | 是 | kebab-case；必须与文件名一致 |
| `description` | 是 | 用于 preset 卡片与委派工具描述 |
| 正文 | 是 | agent instructions |
| `model` | 否 | `{ provider?, model?, reasoning-effort? }`；映射到 `agentOptions`；必须是已注册 route |
| `tools` | 否 | 抽象名数组；省略 = 默认集（见下）；`mcp` 表示本包全部 MCP 工具 |
| `expose` | 否 | `session` / `subagent`；默认 `subagent` |

工具词表（抽象名 → DSH 插件行）：

| 抽象名 | DSH |
|---|---|
| `fs` | `@deepseek-ai/dsh-tool-fs` |
| `fs_search` | `@deepseek-ai/dsh-tool-fs-search` |
| `shell` | `@deepseek-ai/dsh-tool-pwsh`（win）/ `dsh-tool-bash` |
| `jobs` | `@deepseek-ai/dsh-tool-jobs` |
| `schedule` | `@deepseek-ai/dsh-tool-schedule` |
| `skill` | `@deepseek-ai/dsh-tool-skill` |
| `goal` | `@deepseek-ai/dsh-tool-goal` |
| `todo` | `@deepseek-ai/dsh-tool-todo` |
| `ask_user` | `@deepseek-ai/dsh-tool-ask-user` |
| `web` | `@deepseek-ai/dsh-tool-web` |
| `present` | `@deepseek-ai/dsh-tool-present` |
| `mcp` | 本包 MCP 工具（展开为 allow 名单） |

默认工具集（`tools` 省略时）= 上表的抽象工具词表去掉 `mcp`；委派类
（`subagent`、`subagent_fork`、`workflow`）、`plugin_manager`、`run_code` 和
plan mode 本来就不在这份词表里。`tools` 省略时的实际可见工具还取决于 `expose`：
`session` 不追加 gate、会继续继承全局工具；`subagent` 当前不做额外裁剪（见下）。

暴露级别：

- `session`：注册 Agent Preset（id = `<packId>.<name>`）。加载器用
  `buildSessionPreset()` 按标准预设的结构**主动构造**插件行（不是运行时修改
  `standard`）：persona 的 `prefix` 是正文，另含 agent-instructions、time-context
  与隔离的 compaction 组；再按 `tools` 选择工具行。`tools` 显式给出（含空数组）时
  追加 gate，用 `TOOL_NAMES` 映射出的名字和本包 `mcp` 工具生成 allow；gate 从
  无作用域的 `ctx.tools.getAll()`（全局工具视图）计算 deny，所以不挡 preset 自己
  工具行注册的名字。省略时不加 gate。preset 出现在会话模式选择器，用户可用来新建
  会话；模型也可委派。
- `subagent`：**不注册 preset**，但会进入统一的 `agentIndex`；子会话继承父会话当前
  组合。加载器在 `agent/created`（serial、await）时对子 ctx：
  - 始终用 `ctx.systemPrompt.section({ name: 'dspack:<packId>:<name>', order: 1,
    text: 正文 })` 注入 instructions（会叠在父组合提示之后）；
  - `tools` 显式给出时，把 `TOOL_NAMES` 映射出的工具名（含 `mcp` 时加入本包 MCP
    工具）过滤为子 scope 当前存在的名字；过滤后非空才
    `ctx.tools.restrict({ allow })`；随后安装 guard，拒绝 `subagent` /
    `subagent_fork` / `workflow` / `dspack_delegate`；
  - `tools` 省略时，当前 `injectChild()` 在裁剪前直接返回，不调用 `restrict` 或
    guard；继承工具可能仍可见。`startActivation` 的 `maxDepth: 1` 只约束**本次创建
    的 child**，不会持久化成子会话后续委派的上限。之后继承的 `subagent` /
    `subagent_fork` 按自己的配置或 Host `subagent.maxDepth` 判断（默认 1，可调高）；
    `workflow` 在 DSH 0.3.0-rc.1 的启动路径不传 `maxDepth`，因此不受该上限限制；
    只有每次固定传 `maxDepth: 1` 的 `dspack_delegate` 会因深度 2 被拒。
  不出现在任何用户选择器。实际边界见 [04-agents.md](docs/04-agents.md) 与
  [11-gaps.md](docs/11-gaps.md) 的 F 节。
- 冷恢复（`agent/created` 的 `source: 'resume'`）：没有 pending 记录时，从 Session 的
  `subagent` 投影读取 descriptor 的 `label`，在当前 `agentIndex` 找回 dspack 定义并
  重新执行上面的注入。`expose: session` 子会话的 header `agentPreset` 等于自己的
  `<packId>.<name>` 时由 DSH 按 preset 恢复，加载器不重复注入（子代理模式也会记录
  父方 preset，所以不能只看 `agentPreset` 是否存在）。

工具名映射的当前实现另有已知漂移：`TOOL_NAMES.fs` 少了 DSH 0.3.0-rc.1 的
`apply_patch` / `read_image`，`TOOL_NAMES.schedule` 仍使用不存在的
`schedule_delete` / `schedule_update`，漏掉实际的 `schedule_view` /
`schedule_edit`。session preset 自己挂整个插件行，gate 的无作用域全局 deny 名单
不含这些行的实际工具名，通常不受影响；subagent 的 `restrict({ allow })` 会因此
漏掉未映射的真实工具。详见
[04-agents.md](docs/04-agents.md) 第 7 节。

委派工具（全局一条）：

- 名称：`dspack_delegate`
- 参数：`agent`（`<packId>/<name>`）、`prompt`（string）
- 可委派集合：启用、已解析、已授权 `agents` 且能力未关闭的包中，两类 `expose` 的
  agent 都按 `<packId>/<name>` 进入 `agentIndex`。没有可委派 agent 时不注册工具。
- 描述：动态列出当前可委派 agent 的完整引用、`expose`、`description` 和包展示名。
  agent 集合变化时销毁旧注册并重新注册；DSH 在下一个模型步骤读取新定义。父会话
  模型能看到说明中的完整引用；自然语言可用短名，但工具的 `agent` 参数精确查找，
  不接受短名或模糊匹配。
- 执行：
  1. 解析 agent 定义；
  2. 生成 `childId`；仅 `subagent` 在 `pendingChildren` 记录本次定义和本包 MCP 工具名；
  3. `ctx.subagents.startActivation()` 使用 DSH 0.3.0-rc.1 的扁平规格（字段都在
     顶层）：`provider: 'spawn'`、`label`、`childId`、`prompt`（content block
     数组）、`parent`、`maxDepth: 1`、可选的 `agentPreset` / `agentOptions`、
     `signal`、`delivery: 'parent'`；
  4. `expose: session` 传 `agentPreset = <packId>.<name>`；`subagent` 不传，并在
     `agent/created` 时按 `childId` 匹配 pending，注入 prompt section 并按上面的规则
     裁剪/guard；
  5. 返回 `{ subagentId: childId, agent, status: 'accepted' }`；子会话完成后由 DSH
     以 `delivery: 'parent'` 的通知送回结果，不以工具返回值同步返回。
- 两个入口最终调用同一个 `manager.delegate()`：模型调用 `dspack_delegate`，或人执行
  `/dspack delegate <packId>/<name> <prompt>`（短形式 `/dspack-delegate`）。后者只按
  第一个空白切分引用与 prompt，不再做名称解析。
- 再委派的实际边界：显式 `tools` 时由 guard 在调用层拒绝四个委派工具（`restrict`
  成功时四个工具已不可见，guard 是跳过 restrict / 调用异常时的补充）；省略
  `tools` 时没有 guard/`restrict`。加载器每次调用都传的 `maxDepth: 1` 只检查本次
  要创建的 child，不是对子会话后续所有调用的持久限制（见上）。
- **每次 `dspack_delegate` 都新建会话**，同一个 agent 也不复用上次的 `childId`。
- `dspack_list_conversations({ agent?, limit? })`：调用
  `ctx.subagents.listDescendants(parent.id, signal)`，只保留 `kind: 'child'`、
  `mode: 'continuable'` 且 `label` 在当前 `agentIndex` 里的行；返回
  `{ conversations: [{ subagentId, agent, name?, activity }], total }`（`limit` 默认
  50）。只读，不恢复或创建 Agent；已卸载 agent 的会话不再列出。
- `dspack_send_message({ agent, subagentId, message })`：先用上面的 `listDescendants`
  结果校验目标在当前调用方 catalog 里、`mode: 'continuable'` 且 `label === agent`，
  不匹配就报错且不发送；再调用
  `ctx.subagents.sendMessage(parent, subagentId, [{ type: 'text', text: message }], { signal })`。
  运行中的子会话在下一步收到；空闲或已结束的由 DSH 冷恢复持久 Session（含进程重启）。
  返回 `{ subagentId, agent, status: 'accepted', messageId }`，回复仍以完成通知送回。
- 「存在可委派 agent 时注册」同时适用于上述三个工具；会话列表与续聊都没有斜杠命令。
  `dspack_send_message` 触发 `expose: subagent` 冷恢复时，由前述 resume 注入路径
  重新注入指令和工具限制。

### 5.4 Commands（DSH 原生）

文件：`com.deepseek.dsh/commands/<name>.md`，`name` 来自文件名（`[a-z0-9_-]+`）。

```markdown
---
description: Review the current diff
argument-hint: "[path]"
---

Review $ARGUMENTS for correctness, edge cases, and missing tests.
Return findings as `file:line — problem — fix`.
```

规则：

- `description` 必填；`argument-hint` 可选；`name`（frontmatter）可选，写了必须与文件名一致。
- 占位符：`$ARGUMENTS`（整串原始输入）、`$1`…`$9`（按空白切分）；`$$` 表示字面 `$`；未定义占位符原样保留。
- 注册：`ctx.commands.register({ name, description, input: { hint }, handler })`。
- 执行：渲染正文后 `agent.followup(<user message>)`，排成新的一轮并唤醒 agent。
- 只对用户可见（斜杠命令），模型不能调用；不进入工具表。
- 同名命令冲突：后加载者的该命令不注册，诊断点名双方。
- 不支持 `allowed-tools`/`model`/脚本执行（v1）；要执行就写 hook。

### 5.5 Hooks（DSH 原生）

文件：`com.deepseek.dsh/hooks/hooks.json`。

```json
{
  "version": 1,
  "hooks": {
    "tools/pre-execute": [
      {
        "matcher": "^(fs|pwsh|bash)$",
        "command": "python hooks/pre-tool.py",
        "cwd": ".",
        "timeoutSec": 5,
        "onError": "allow",
        "env": { "PYTHONIOENCODING": "utf-8" },
        "enabled": true
      }
    ],
    "tools/post-execute": [
      { "command": "node hooks/post-tool.cjs", "timeoutSec": 10 }
    ],
    "session/created": [
      { "command": "python hooks/session-start.py" }
    ]
  }
}
```

支持的事件（v1）：

| 事件 | 模式 | 决策 |
|---|---|---|
| `tools/pre-execute` | waterfall | `allow` / `deny` / `ask` |
| `tools/post-execute` | waterfall | `accept` / `block` |
| `tools/result` | emit | 只观察 |
| `session/created` | emit | 只观察 |
| `agent/created` | serial | 只观察 |
| `agent/turn-stopping` | serial | 只观察 |

执行：

- `command` 是字符串，走平台 shell：Windows `pwsh -NoProfile -NonInteractive -Command <command>`；其他 `bash -c <command>`。
- 命令必须是 UTF-8；stdout **只能**是 JSON；日志走 stderr。
- `cwd` 默认包根，可覆盖为包内相对路径。
- `timeoutSec`：pre 默认 5，post 默认 10，范围 0.1–60；超时按 `onError`。
- `onError`：`allow`（默认）或 `deny`；对 post 表示 `accept` / `block`；观察事件忽略。
- 同一事件多条 hook 按声明顺序串行；**首个 deny/block 生效**；没有 deny/block 时，若有 `ask` 则合并为 `ask`。
- 子进程环境先按 DSH 规则清洗（凭据与 `DSH_*`），再合并 `env`；`env` 值支持 `${DSPACK_ROOT}` 展开。
- 注入环境：`DSPACK_ROOT`、`DSPACK_ID`、`DSPACK_EVENT`、`DSH_SESSION_ID`、`DSH_AGENT_ID`、`DSH_TOOL_NAME`。
- stdout 上限 64 KiB；超出或非法 JSON 按 `onError`。

stdin 信封：

```json
{
  "dspack": { "id": "acme-review", "root": "E:/work/plugins/acme-review" },
  "event": "tools/pre-execute",
  "session": { "id": "…" },
  "agent": { "id": "…", "preset": "standard" },
  "tool": { "name": "pwsh", "arguments": { "command": "npm test" } }
}
```

- `tools/post-execute`、`tools/result` 额外带 `result`（规范化结果，序列化上限 64 KiB，超出标 `truncated: true`）。
- `session/created` 带 `source`（`startup|resume|clear|compact`）。
- `agent/created` 带 `source` 与 `parentSession?`。
- `agent/turn-stopping` 带 `turn`/`step` 标识。

stdout 决策：

```json
{ "decision": "deny", "reason": "writes are not allowed" }
{ "decision": "ask", "reason": "run tests?", "displayReason": "…" }
{ "decision": "block", "feedback": "output rejected by policy" }
{ "decision": "allow" }
{ "decision": "accept" }
```

- pre 的 `deny/ask` 映射 `PreToolDecision`；post 的 `block` 映射 `PostToolDecision.block{feedback}`。
- 观察事件忽略 stdout，只记录 exit code/stderr。

安全：hook 是**子进程**，不受会话沙箱限制；默认关闭，逐包授权；指纹覆盖 hooks 配置与脚本。

---

## 6. 加载器

### 6.1 登记记录

存储：`$DSH_HOME/dspack/registry.json`（`dsh-home-paths` 解析；原子写：临时文件 + rename）。

```json
{
  "version": 1,
  "packs": [
    {
      "id": "acme-review",
      "name": "Acme Review",
      "path": "E:/work/plugins/acme-review",
      "enabled": true,
      "capabilities": {
        "skills": true,
        "mcp-http": true,
        "mcp-stdio": false,
        "agents": true,
        "commands": false,
        "hooks": false
      },
      "trust": {
        "fingerprint": "sha256:…",
        "grantedAt": "2026-11-08T08:00:00Z",
        "grantedBy": "user"
      }
    }
  ]
}
```

- `path` 必须是绝对路径。
- 记录不属于 DSH profile；DSH 重启只重放记录。
- 记录损坏时备份为 `registry.json.corrupt-<ts>` 并从空表启动，诊断可见。

### 6.2 生命周期

```text
apply
  ├─ 读取 registry
  ├─ 启动对账：逐包 stat → parse → 指纹比对 → 加载/标 needs-review
  ├─ 注册全局工具（dspack_list/status/rescan/delegate）
  └─ 注册 /dspack-* 命令

rescan(packId?)
  ├─ 卸载该包已注册资源（逆序 dispose）
  ├─ 重新 parse + 指纹比对
  └─ 重新加载；指纹不符 → needs-review（执行类能力不加载）

remove(packId)
  ├─ 逆序 dispose 全部资源
  ├─ 删除记录
  └─ 持久化

unload(loader)
  └─ 逆序 dispose 所有包 + 工具 + 命令
```

- **不常驻监听**：运行中改文件不自动生效，靠 `rescan`。
- 启动对账是唯一一次自动扫描：加载 DSH 停机期间的改动。

### 6.3 信任流程（`/dspack-add <path>`）

1. 解析绝对路径；不存在/不可读 → 错误。
2. 读 `plugin.json`；缺 `name` → 拒绝。
3. 读 `com.deepseek.dsh/manifest.json`；`schemaVersion` 不支持 → 拒绝。
4. 扫描能力，生成"将要发生什么"：
   - 包 id/名称/路径；
   - skills 数量与名称；
   - MCP server 列表（含 **完整命令行**、URL）；
   - agents 列表与暴露级别；
   - commands 名称；
   - hooks 事件与**完整命令**；
   - 指纹。
5. `ctx.userQuestions.ask(...)`：多选能力授权（默认勾选：skills、agents、mcp-http；不勾：mcp-stdio、commands、hooks）。只有**根 agent** 能发起；无回答者/被取消 → 拒绝登记。
6. 写记录 → 加载 → 返回状态。
7. 对已存在的包再次 `/dspack-add`：走同一流程，展示差异，更新指纹与授权（用于解除 `needs-review`）。

`/dspack-remove <packId>`：确认后卸载并删记录（确认用 `userQuestions.ask` 是/否）。
`/dspack-list`、`/dspack-rescan [packId]`：直接执行。

### 6.4 指纹

- 输入：`plugin.json`、`mcp.json`、`com.deepseek.dsh/manifest.json`、`com.deepseek.dsh/` 下所有文件、`manifest.trustFiles` 列出的文件。
- 算法：按相对路径排序，`sha256(路径 + "\0" + 内容)` 逐文件，再对结果串做 sha256；缺文件参与占位。
- 记录值形如 `sha256:<hex>`。
- 不一致时：
  - 包状态 `needs-review`；
  - **MCP（含 http/stdio）与 hooks 不加载**；
  - skills、agents、commands 仍按记录授权加载；
  - `dspack_status` 列出差异文件。
- 指纹不匹配**不会**自动更新；必须重新 `/dspack-add` 授权。

### 6.5 工具与命令面

模型工具（只读 + 委派）：

| 工具 | 参数 | 作用 |
|---|---|---|
| `dspack_list` | `limit?` | 列出登记包、状态、能力、诊断摘要 |
| `dspack_status` | `id` | 单包详情与诊断 |
| `dspack_rescan` | `id?` | 重扫一个或全部包 |
| `dspack_delegate` | `agent`, `prompt` | 委派给某个 dspack agent |
| `dspack_send_message` | `agent`, `subagentId`, `message` | 给已有 dspack 子会话再发消息（续聊） |
| `dspack_list_conversations` | `agent?`, `limit?` | 列出可继续的 dspack 子会话 |

用户命令：

| 命令 | 参数 | 作用 |
|---|---|---|
| `/dspack-add` | `<path>` | 登记/复核并授权 |
| `/dspack-remove` | `<packId>` | 卸载 |
| `/dspack-list` | — | 列表 |
| `/dspack-rescan` | `[packId]` | 重扫 |
| `/dspack-status` | `<packId>` | 单包详情（实现补充） |
| `/dspack-delegate` | `<packId>/<name> <prompt>` | 以该 agent 开子会话（实现补充） |
| `/dspack` | `<list\|status\|rescan\|add\|remove\|delegate\|help>` | 分发器（实现补充） |

实现补充了 `/dspack-status`、`/dspack-delegate` 与分发器 `/dspack`。
**命名边界**：模型工具用下划线（`dspack_list`，不进入 `/` 菜单），用户命令用连字符
（`/dspack-list`，不进入工具表），两者不互为别名。

模型**没有** add/remove 入口。

### 6.6 命名、冲突与错误模型

- 包 id：见 §3；冲突加路径 hash。
- skill：后加载者冲突项不加载，诊断 `capability.conflict`。
- MCP：`serverName` 前缀包 id；包内重名 → 后者失败。
- agent：`<packId>.<name>` 全局唯一（包内重名报错）。
- command：包内重名报错；跨包冲突后者不注册。
- 工具名：`dspack_*` 固定；委派参数用 `<packId>/<name>`。

状态：

| 状态 | 含义 |
|---|---|
| `ok` | 全部授权能力已加载 |
| `partial` | 部分能力失败/跳过 |
| `needs-review` | 指纹不符，执行类能力停用 |
| `failed` | 解析/加载整体失败 |
| `missing` | 路径不存在 |
| `disabled` | 记录中 `enabled: false` |

诊断码：`pack.id-conflict`、`manifest.unsupported-version`、`manifest.invalid`、`capability.invalid`、`capability.unsupported`、`capability.conflict`、`trust.needs-review`、`path.missing`、`mcp.transport-unsupported`、`hook.invalid`、`agent.invalid`、`command.invalid`、`skill.invalid`。

---

## 7. 能力 → DSH 注册点

| 能力 | DSH API | 生效时机 | 撤销 |
|---|---|---|---|
| skills | `ctx.skills.registerProvider()` | 下一次 pre-step | disposer |
| MCP | `ctx.plugin(McpClient, cfg)` / `fiber.dispose()` | 下一次请求 | fiber |
| agents（session） | `ctx.agentPresets.register()` | 新会话 / 委派 | unregister |
| agents（subagent） | `agent/created` → `systemPrompt.section()` + `tools.restrict()` | 子会话第一次请求前 | 子 ctx 销毁 |
| commands | `ctx.commands.register()` | 立即（用户下一次 `/`） | disposer |
| hooks | `ctx.on(event, ...)` | 立即 | disposer |
| 委派 | `ctx.subagents.startActivation()` | 调用时 | 子会话生命周期 |

---

## 8. 安全

- 加载器是 **host 代码**：读任意路径、起子进程，不受工作区沙箱限制；安装它本身需要 DSH 的插件安装审批。
- 可执行面只有两个：**MCP（http/stdio）** 与 **hooks**；默认 stdio 与 hooks 关闭。
- 子进程环境先清洗凭据与 `DSH_*`，再显式注入/合并；不隐式继承秘密。
- 所有能力路径、hook `cwd`、`trustFiles` 必须 realpath 后仍在包根内；否则拒绝。
- 不在模型侧提供 add/remove/信任工具；信任只能由人通过 `userQuestions` 确认。
- 指纹变更使执行类能力失效，直到人工复核。
- 不提供沙箱；需要隔离时用 HTTP MCP + 容器/独立用户。

---

## 9. 验收清单（spike）

1. 本地安装加载器；`$DSH_HOME/dspack/registry.json` 为空时正常启动，`dspack_list` 为空。
2. 准备一个只含 `plugin.json` + `skills/` + `mcp.json` 的包；`/dspack-add` 弹出信任问题，授权后：
   - skill 在下一步出现在目录，`skill` 工具可加载正文；
   - MCP 工具出现在下一次请求，可调用；
   - `dspack_list/status` 显示 `ok`。
3. 重启 DSH：不改文件 → 自动恢复；停机期间改 `hooks.json` → `needs-review`，MCP/hooks 不加载。
4. agents：一个 `expose: session` 的 agent 出现在自定义预设并可开新会话；一个默认 `subagent` 的 agent 不可见，但 `dspack_delegate` 能调用并返回结果。
5. commands：`/review` 注入模板并唤醒 agent；`$ARGUMENTS`/`$1` 替换正确。
6. hooks：`tools/pre-execute` 的 `deny` 能拦住工具；`ask` 触发审批；超时/坏 JSON 按 `onError`。
7. `/dspack-remove`：MCP 子进程关闭、skills/tools/commands 消失、preset 消失、记录删除。
8. 失败隔离：一个包解析失败不影响另一个包，也不阻塞 DSH 启动。

---

## 10. 延期与明确不做

延期：

- 常驻文件监听（v1 只有启动对账 + 手动 rescan）。
- 指纹拆分（执行面 / 内容面）——当前任何 `com.deepseek.dsh/` 变更都会触发 needs-review。
- hook 的 `content/value` 替换、`turn-stopping` 的 continue、`subagents/start|end` 事件。
- per-agent skills、per-agent MCP server。
- 设置页 UI（v1 用命令 + 工具）。
- 版本约束（`engines.dsh`）与升级流程。
- 市场/registry。

明确不做：

- 外部专属格式的 importer。
- 宿主进程内代码入口（`entry.js`）。
- 把 dspack 装进 profile / 改 `dsh.profile.bundles`。
- 运行时仿真其他 Harness 的语义。

---

## 11. 示例

### 11.1 完整包

```text
acme-review/
├── plugin.json
├── icon.svg
├── skills/
│   └── code-review/
│       └── SKILL.md
├── mcp.json
└── com.deepseek.dsh/
    ├── manifest.json
    ├── agents/
    │   ├── reviewer.agent.md
    │   └── fixer.agent.md
    ├── commands/
    │   └── review.md
    └── hooks/
        ├── hooks.json
        └── pre-tool.py
```

`plugin.json`：

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "acme-review",
  "version": "1.0.0",
  "description": "Code review capabilities for Acme"
}
```

`com.deepseek.dsh/manifest.json`：

```json
{
  "schemaVersion": 1,
  "meta": { "title": "Acme Review", "icon": "./icon.svg" },
  "trustFiles": ["./com.deepseek.dsh/hooks/pre-tool.py"]
}
```

`reviewer.agent.md`：

```markdown
---
name: reviewer
description: Review code changes for defects and missing tests.
model:
  model: deepseek-flash
  reasoning-effort: high
tools: [fs, fs_search, shell, todo, ask_user, skill, mcp]
expose: session
---

You are a code reviewer. Inspect the diff, check edge cases and project
conventions, and report defects with file:line and a concrete fix.
```

`commands/review.md`（命令）：

```markdown
---
description: Review the current diff
argument-hint: "[path]"
---

Review $ARGUMENTS for correctness, edge cases, and missing tests.
Return findings as `file:line — problem — fix`.
```

`hooks.json`：

```json
{
  "version": 1,
  "hooks": {
    "tools/pre-execute": [
      {
        "matcher": "^(pwsh|bash)$",
        "command": "python com.deepseek.dsh/hooks/pre-tool.py",
        "timeoutSec": 5,
        "onError": "deny"
      }
    ]
  }
}
```

`pre-tool.py`：

```python
import json, sys
payload = json.load(sys.stdin)
cmd = payload.get("tool", {}).get("arguments", {}).get("command", "")
if "rm -rf" in cmd:
    print(json.dumps({"decision": "deny", "reason": "destructive command"}))
else:
    print(json.dumps({"decision": "allow"}))
```

### 11.2 注册记录

见 §6.1。

---

## 12. 与既有分析的差别

- 原分析里的 `importer`、`entry.js`、`dsh-hooks-codex` 桥接均不再适用。
- 外部专属格式一律不碰。
- 名字统一为 dspack；工具/命令/环境变量不再使用 `plugin_*` 前缀。
- 这是规范草案，不是 DSH 官方能力；所有 DSH API 以 0.3.0-rc.1 实机为准。
