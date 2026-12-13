# 在 DSH 里实现「Codex/Copilot 风格插件工程识别器」——可行性、加载逻辑与热生效分析

> 分析对象：本机实际安装的 DeepSeek Harness **0.2.1-rc.5**（Desktop，profile `desktop`）。
> 证据来源：从 `D:\DeepSeek Harness\resources\app.asar` 提取的运行时代码与随包 README，落在 DSH 会话
> 工作区根目录的 `_dsh_asar/dsh/node_modules/@deepseek-ai/`（下文路径都相对这个目录，不在本仓库内）。凡标「实机」的结论都来自这份
> 0.2.1-rc.5 代码，而不是那份对话里的转述。
>
> 说明：对话里的 ChatGPT 回答大方向没错，但若干关键结论与这一版本的实机不符；本文先把偏差列出来，
> 再给出可落地的设计与「加路径 / 装卸载是否要重启」的准确答案。

---

## 0. 一句话结论

**可行，但要把它定义成「DSH 宿主侧的能力适配器插件」，而不是「让 DSH 原生读 Codex 插件」。**

四类能力的真实可行性并不相同：

| 能力 | 可行性 | 保真度 | 说明 |
|---|---|---|---|
| Skills (`SKILL.md`) | **高** | 接近 100% | DSH 原生就是 SKILL.md + frontmatter 模型，且支持运行时注册 Provider、每步刷新目录 |
| MCP | **高** | 接近 100% | 协议本身就是跨 Harness 的；DSH 有官方 MCP Client，工具名 `mcp__<server>__<tool>` |
| Subagents | **中** | 语义要重写 | DSH **没有**「Agent 定义注册表」；只有执行后端 Provider + Agent Preset（插件组合） |
| Hooks | **中低** | 需要适配层 | 安装包里**没有** Hook Bridge（`dsh-hooks-codex` 只在 devDependencies 里），但有完整的工具/会话拦截事件 + 子进程能力，可自研 |

关键结论先给：

1. **你的插件本身是一个普通 DSH Bundle**，用 DSH 的插件页 / `plugin_manager` 安装；它不是「DSH 的插件发现器」，而是「外部插件工程的解释器」。
2. **安装后主动添加路径、识别该路径下插件能力：可以做到，且不需要重启 DSH。** 但扫描、解析、注册全部由你的插件实现——DSH 不会自动扫描任意目录。
3. **首次安装 / 卸载是否要重启：分场景。** 本机 Desktop 是 live profile（HMR 已挂），新装 Bundle 与卸载通常当场生效；headless / sdk / acp 或 HMR 关闭时必须重启；**升级/替换已安装包**经常需要重启；**你的插件内部新增路径**任何情况下都不需要重启 DSH。
4. 最大的技术风险不在 Skills/MCP，而在 **Subagent 的语义错位** 与 **Hooks 的信任/语义映射**。

---

## 1. 先纠正对话里的关键偏差（这决定你的设计）

| 对话里的说法 | 0.2.1-rc.5 实机事实 | 对你的影响 |
|---|---|---|
| 「DSH 有 `dsh-hooks-codex` Hook Bridge，可把 Codex Hooks 映射到 DSH 扩展点」 | `@deepseek-ai/dsh/package.json:110-116` 里 `dsh-hooks-codex`、`dsh-hooks-claude-code` 只出现在 **devDependencies**；安装目录里没有这两个包；全树搜不到 `PreToolUse` / `SessionStart` / `hooks.json` 的运行时实现（只有生成的 API 目录里残留 `claudeCodeMods` 类型）。 | Hook 兼容层必须**自己写**：事件映射 + `ctx.subprocess` 执行脚本。 |
| 「Codex 的 `agents/*.toml` 可以解析成 DSH Subagent 配置」 | DSH **没有** Agent 定义注册表，也没有按目录扫描 Agent 的实现。`ctx.subagents` 注册的是**执行后端**（`start` / `prepareContinuable`），进程级单例；「角色」这一层是 **Agent Preset**（`id + plugins` 插件组合，没有 instructions 字段）。 | 外部 Agent 角色不能 1:1 翻译，必须重新映射（见 §4.3）。 |
| 「安装后重启 `dsh web`」 | Web/Desktop profile 默认挂 `dsh-hmr`，profile patch 改动与 Plugin Manager 的安装/卸载会**当场重组**；headless/sdk/acp 才只在启动时应用。 | 结论要分 profile，不能一概而论。 |
| 「`dsh plugin --profile web add link:/path`」可用于本机 | `dsh plugin` 只是把参数转发给 profile 目录里的 pnpm；**Desktop profile 由 Desktop shell 管理，CLI 拒绝**。本机实际入口是 Web 侧栏「插件」页 / `plugin_manager` 工具。 | 你现在的安装路径是 GUI，不是 CLI。 |
| 「`ctx.subagents` 注册 Provider 后模型就能用子 Agent」 | 还要有消费者：`dsh-tool-subagent` 监听 `provider-added` 才挂出委托工具；且 provider 是 host 全局单例，不能按会话隔离。 | 动态注册后端可行，但角色可见性另说。 |
| 「插件可以直接参与/替换 Agent Loop」 | 扩展点是 Service + 事件（waterfall/emit），能拦截、能改写工具结果，但不能凭空替换内部实现。 | 别按「改源码」的思路设计。 |
| 「MCP 配置里一个 servers 映射」 | 一个 `dsh-mcp-client` 实例 = 一台服务器（`serverName` + transport）；多台就挂多个实例。 | 加载器要为每台 server 挂一个 fiber。 |
| 「安装 == 生效」 | 安装成功 ≠ 激活成功；结果里的 `application` / `restart-required` 才决定是否 live。 | 你的插件要自己检查激活结果。 |

对话里正确的部分：Profile/Bundle/Patch 分层、`apply(ctx)` 入口、`ctx.effect` 生命周期、`inject` 服务依赖、`ctx.tools.register()`、Skill Provider 三件套（Provider / Registry / Tool）、MCP 工具注册、Cordis 的 Fiber 清理——这些都在实机代码里成立。

---

## 2. DSH 真实的加载逻辑（从进程启动到模型看见能力）

### 2.1 启动组合：Profile → Bundles → Patch → Loader 条目树

```
$DSH_HOME/profiles/<name>/
├── package.json        dsh.profile.bundles = [bundle1, bundle2, ...]   ← 有序
├── cordis.patch.yml    用户 patch 层（最后覆盖）
└── node_modules/       profile 自己安装的第三方 bundle

启动：
空根
 ├─ 依次叠加每个 bundle 的 dsh.bundle.patch（一个文件或有序文件列表）
 ├─ profile 自己的 cordis.patch.yml
 ├─ $DSH_HOME/cordis.patch.yml（home 层）
 └─ --patch 覆盖层
        ↓
   Loader EntryTree（每行 = 一个插件：id / name / config / disabled / inject）
        ↓
   Loader 逐个 import(name)，调用 apply(ctx, config)（或挂载 Service 类）
```

证据：
- `dsh-app-boot/README.zh.md:50`：bundle patch、patch 层顺序、`--dump-config`。
- `dsh-package-manifest/README.zh.md:46`：`dsh.bundle.patch` 是路径或有序路径列表。
- `dsh-base/cordis.patch.yml`：整个基础组合（tools / skill / subagent / mcp-resources 等行的真实 id）。
- 本机 profile：`C:\Users\ZhangXing\.dsh\profiles\desktop\package.json` 里 `dsh.profile.bundles` 已装 8 个 bundle（含第三方 `dsh-context`、`dsh-better-sidebar`、`dshmarket` 等），`patchReload: "live"`。

### 2.2 插件单元与生命周期

一个 Host 插件模块导出两种形态之一（`dsh-agent-preset/skills/cordis-plugin-development/references/host-plugin.md:57-64`）：

```ts
export function apply(ctx: Context, config: Config) {}
export const inject = ['skills', 'tools', 'loader']
export const Config = z.object({ ... })
// 或：export default class MyService extends Service { ... }
```

**最重要的一条机制：注册即 effect。** `ctx.tools.register()`、`ctx.skills.registerProvider()`、`ctx.subagents.registerProvider()`、`ctx.agentPresets.register()`、`ctx.on(...)` 都返回 disposer，并挂在调用方 fiber 上；插件卸载 / 行禁用 / 配置重载时自动撤销。

- `dsh-tools/lib/index.js:2974-2983`：`register()` 就是 `layers.effect(ctx, ...)`。
- `dsh-skill/lib/index.js:147,193`：`registerProvider` / `register` 返回 disposer。
- `dsh-subagent/lib/types/index.js:372-404`：Provider 注册在 `ctx.effect` 内，卸载时发 `subagent/provider-removed`。
- `dsh-agent-preset-registry/lib/index.js:470-521`：`register()` 返回 `unregister`。

### 2.3 模型侧组装时机：每个 step 重新组装，不是会话快照

这是「热生效」的根本原因。

```
agent loop 每个 step：
  assembly = await ctx.systemPrompt.assemble(...)       // dsh-agent-loop:907
    ├─ 合并各插件贡献的 prompt section（每次调用 text()）
    └─ 收集 tool provider → ctx.tools.schemas(scope)     // 每次重算
  buildRequest(..., assembly.tools)                     // :1075
    tools 作为 LLM API 的独立参数（不是 system prompt）  // dsh-llm-deepseek:1725,1736
  模型返回后执行工具 → 下一步重新组装
```

- 工具表**每 step 重算**：`ToolRuntime.view()` / `schemas()` 没有缓存（`dsh-tools:3055,3119`）；agent loop 不订阅 `tools/change`，只是每次重读。
- 工具增删会被记录成 `tool-addition` / `tool-removal` developer 消息，并写新的 `request/header`（`dsh-agent-loop:1242-1259`）。
- Skills 目录**每 step** 由 `dsh-tool-skill` 在 `agent/pre-step` 里 `ctx.skills.snapshot()`，摘要变了才追加/替换一条 `<available_skills>` 消息（`dsh-tool-skill:931-964, 1059-1076`）。
- `skill` 工具真正加载时**重新读盘**（`dsh-skill-filesystem:114-133, 667-730`），不在内存里缓存全文。

结论：**只要注册/注销发生在第二步之前，模型下一次请求就能看见**；同一 turn 内下一步也可以。

### 2.4 运行时挂载 / 卸载入口（你的插件可用的三种）

| 手段 | API | 适用 | 注意 |
|---|---|---|---|
| 挂 Cordis 插件（Loader 条目） | `await ctx.loader.create({ name, config })` / `ctx.loader.remove(id)` | 外部工程本身就是一个 DSH 插件包 | 条目只存在于内存树（`Loader.write()` 是 no-op，`cordis-plugin-loader/src/index.ts:171-173`）；**不写 profile、不持久化、跳过版本兼容预检**（`dsh-hmr/README.zh.md:114`） |
| 直接挂插件实例 | `ctx.plugin(PluginClass, config)` → 返回 fiber，`fiber.dispose()` 卸载 | 例如 `ctx.plugin(McpClient, cfg)`（DSH 自己在 ACP 里就这么做，`dsh-acp/lib/index.js:216-219`） | fiber 作用域注册，随插件卸载自动清理 |
| 注册资源 | `ctx.skills.registerProvider()` / `ctx.tools.register()` / `ctx.subagents.registerProvider()` / `ctx.agentPresets.register()` | 能力适配（推荐主路径） | 各自返回 disposer，**必须在自己的 effect 里保存**，否则插件卸载后残留 |

真实先例：`dsh-host-directory-picker-auto/lib/index.js:128-162` —— DSH 自己用一个 Host 插件在运行时 `loader.create` 挂载 native/browse 两种实现，并在 `ctx.effect` 的清理函数里逐个 `fiber.dispose()` + `loader.remove(id)`。你的「加载器插件」可以完全照这个模式写。

---

## 3. 四类能力的真实接入点

### 3.1 Skills：最顺滑，几乎零损耗

**Provider 契约**（`dsh-skill/lib/index.js:147-250`，API 目录 `dsh-tool-cordis/lib/types/api-catalog.js:7607-7616`）：

```ts
ctx.skills.registerProvider(() => ({
  name: 'codex:<pluginId>',                      // 必填，唯一
  async list() {                                  // 每次 collect 都可能被调用
    return candidates   // { name, description, source, provider, rank,
                        //   invocation:{modelInvocable,userInvocable},
                        //   resourceBase, locator }
  },
  async get(candidate, { signal }) {
    return { ...summary, content }                // 调用时现读 SKILL.md
  }
}))
```

要点：
- `registerProvider` 的工厂是**同步**的；异步初始化放 `list()`。
- `candidate.provider` 必须等于 `provider.name`，否则整批候选被丢弃。
- 同一层内按 `rank` 升序，再按注册顺序、provider 内部顺序；跨层（agent 作用域）近层直接覆盖。
- 系统 rank：project-dsh 100、project-agents 200、runtime 250、custom 300、user-dsh 400、user-agents 500、bundled 600（`dsh-skill-filesystem:149-187`）。
- 官方嵌入型 Provider 范例：`dsh-skill-office/lib/index.js:58-102`（读包内 `assets/*/SKILL.md`）。
- 文件系统 Provider 的配置：`customSkillDirs`、`watch*`、`bundledSkillDir`（`dsh-skill-filesystem:30-43`）；发现**只有一层深度**（`<root>/<name>/SKILL.md` 或 `<root>/<name>.md`），不支持 `**/SKILL.md`。
- 运行时新增目录：watcher 会让 registry 失效（`list()` 每次重扫），**同一会话下一步可见**；只有 `watch:false` 才会长期陈旧。

对兼容层的意义：Codex / Claude Code 的 `SKILL.md`（`name` + `description` frontmatter）基本可以原样喂给 DSH 的 Provider；DSH 会忽略它不认识的字段。这是四条线里唯一「几乎不用翻译」的。

### 3.2 MCP：协议级兼容，接入点明确

- 一实例一 server：`serverName` + `transport`（`stdio` | `streamable-http`），没有 `servers` map，也没有 SSE（`dsh-mcp-client/lib/index.js:746-801`）。
- 工具名 `mcp__<serverName>__<rawName>`，规范化后 64 字符，冲突时加 hash（`:96-102`）。
- 启动即连接（`apply` 里 await `connection.ready`，`:823-832`）；工具在 `tools/list_changed` 时**整代原子替换**（`:601-640`）。
- 卸载时关闭 transport / 杀子进程 / 注销全部工具（`:701-716`）。
- 两种接法：
  1. **挂官方 Client**：`ctx.plugin(McpClient, config)`，每台 server 一个 fiber（DSH ACP 的做法）；
  2. **自建客户端**：用 MCP SDK 连接，再用导出的 `createMcpToolDefinition()` + `ctx.tools.register()`（`dsh-mcp-client` 导出，README:123）。
- 配置改动（patch 里改一行）会触发**整插件重挂载**：旧连接关闭、新进程启动、工具重注册——是 live 的，但不是「原地改参数」。

### 3.3 Subagents：能力存在，但语义错位（最容易踩坑）

实机事实（`dsh-subagent/lib/types/index.js:372-404`、`dsh-tool-subagent/lib/index.js:230-256, 337-346, 498-518`）：

- `ctx.subagents` 注册的是**执行后端**：`{ name, capabilities, inheritsParentContext, start?, prepareContinuable? }`。本安装只有 `spawn` / `fork` 两个 in-process provider，**没有** ACP / Codex / Claude Code provider。
- 没有「Agent 定义（名字/描述/指令/工具权限）」这一层；持久化的是 composition descriptor（mode/provider/label/persona/toolFilter）。
- 角色 = **Agent Preset**：`{ id, name?, description?, order?, plugins: [...] }`，可以运行时 `ctx.agentPresets.register()`（返回 unregister），但**只影响之后创建的 Agent**（`dsh-agent-preset/README.zh.md:12`），且只能 Host 侧 JS 注册。
- 委托工具 `subagent` 的 `agent_preset` 是**挂载时从配置算出的静态 choice 列表**（`agentPreset` + `allowedAgentPresets`），模型传别的值会被拒绝（`:230-256`）。工具描述也在挂载时生成。
- 模型可见性 ≠ Agent 列表：委托工具 description 是静态的；另有**每请求重算**的 prompt section 说明可见的委托工具（`:509-518`）。

因此「解析 `agents/*.toml` → 注册成 DSH Subagent」这条路**没有现成 API**。可行的三种映射：

| 方案 | 做法 | 代价 |
|---|---|---|
| A. 角色 = Agent Preset + 自定义委托工具 | 为每个外部 agent 生成 preset（persona + 工具插件），自己注册一个 `run_agent(name, task)` 工具，内部用 `ctx.subagents` 创建子会话并指定 `agentPreset` | 需要一个自定义委托工具；preset 的 plugins 组合要翻译工具权限 |
| B. 角色 = 一个工具 | `run_<role>(task)` 工具内部起子 Agent；对模型表现为工具而非「子代理列表」 | 最轻、最可控，但不是「subagent 发现」体验 |
| C. 外部运行时 | 若外部 agent 本身有独立运行时（Codex/Claude），接成 provider 后端 | 本安装没有这类 provider，需要自己实现 `start`，深度较大 |

### 3.4 Hooks：没有 Hook 协议，但有完整的拦截缝

实机拦截点（`dsh-tools/lib/index.js:3321, 3427, 3600`；API 目录 `:4468-4505, 6427, 6383`）：

| 缝 | 模式 | 能做什么 |
|---|---|---|
| `tools/pre-execute` | waterfall | `allow` / `deny{reason}` / `cancel` / `ask`；**不能改参数** |
| `ctx.tools.guard()` | 同步 | 只拒绝（顺序无关的强拒绝） |
| `tools/execute` | waterfall | 包住执行，可换 signal / 返回不同结果 |
| `tools/post-execute` | waterfall | 替换 content/value，或 `block{feedback}` |
| `tools/result` | emit | 只观察（冻结结果） |
| `approval/request` | waterfall | 审批决策 |

生命周期事件：`session/created`、`session/disposed`、`session/event`、`agent/created`（`source: startup|resume|clear|compact`）、`agent/pre-step`、`agent/request`、`agent/status`、`agent/turn-stopping`、`agent/inbox/*`、`subagent/start|end`；日志级 `turn/start`、`turn/end`、`tool/call`、`tool/result`。

- **没有** `UserPromptSubmit` 那样的「提交前否决」；最接近的是 `agent/pre-step`（拒绝/替换本步输入）。
- 执行外部脚本用 `ctx.subprocess.spawn({ argv, cwd, env, stdio, graceMs })`（`dsh-subprocess` 抽象 + `dsh-subprocess-local` provider），自己处理 env 清洗、cwd、超时、退出码、stdout 解析。
- 映射到 Codex 语义大致是：`PreToolUse → tools/pre-execute`、`PostToolUse → tools/post-execute`（改结果）或 `tools/result`（只看）、`SessionStart → session/created / agent/created`、`Stop → agent/turn-stopping` 或 `turn/end`。
- 安全：Codex 有 Hook 信任审核；DSH 没有内建。**Hook 脚本执行必须做成显式信任开关**，否则等于「装插件即任意命令执行」。

### 3.5 汇总

| 能力 | 原生 API | 生效时机 | 卸载 | 主要坑 |
|---|---|---|---|---|
| Skills | `ctx.skills.registerProvider()` / `register()` | 下一步（pre-step 快照） | disposer / fiber | 名字必须 kebab-case；一层深度；catalog 进会话历史 |
| MCP | `ctx.plugin(McpClient, cfg)` 或 `createMcpToolDefinition` + `ctx.tools.register` | 下一次请求 | fiber.dispose / disposer | 一 server 一实例；配置改动=重挂载；进程/凭证 |
| Tools（自建） | `ctx.tools.register(defineTool(...))` | 下一次请求 | disposer | 命名冲突、schema 合法性 |
| Subagents | `ctx.subagents.registerProvider` / `ctx.agentPresets.register` | provider 即时（tool 监听挂载）；preset 只影响新 Agent | disposer / unregister | 角色/preset 枚举静态；host 单例 |
| Hooks | Cordis 事件 + `ctx.subprocess` | 立即 | `ctx.on` 的 disposer | 无协议；语义差异；信任模型 |

---

## 4. 你的插件应该怎么设计

### 4.1 定位

`dsh-agent-plugin-loader`：一个 **Host Bundle**，读取「外部 Agent 插件工程」的目录与 manifest，把其中的能力翻译成 DSH 原生注册；不修改 DSH 内部，不依赖未安装的包。

```
外部工程（Codex / Copilot / 自定义）
  plugin.json | .codex-plugin/plugin.json | .claude-plugin/* | com.github.copilot/
  skills/<name>/SKILL.md
  mcp.json | .mcp.json
  agents/*.toml | agents/*.agent.md
  hooks/hooks.json
        │
        ▼
dsh-agent-plugin-loader（单个 Host 插件）
  ├─ discovery    roots 配置 / 运行时增删 / watch
  ├─ manifest     portable / codex / copilot / dsh 多格式识别 → NormalizedPlugin
  ├─ adapters     skill / mcp / agent / hook
  ├─ runtime      per-plugin 资源作用域 + disposers + 状态
  └─ surface      工具：list / add / remove / rescan / enable
        │
        ▼
ctx.skills / ctx.tools / ctx.subagents / ctx.agentPresets / Cordis events
```

### 4.2 生命周期状态机

```
Discovered → Parsed → Validated → Registered → Active
                                      │           │
                                      └─ Failed   └─ Reloaded / Disabled
卸载：按注册逆序 dispose（skills provider → tools → mcp fibers → listeners）
```

每个外部插件单独一个作用域（`LoadedPlugin { id, root, status, disposers[], resources }`），这样能单独启用/禁用/重载/回滚，也能在卸载时只撤销自己的资源。

### 4.3 关键代码骨架（全部是实机存在的 API）

```ts
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import * as McpClient from '@deepseek-ai/dsh-mcp-client'

export const name = 'agent-plugin-loader'
export const inject = ['skills', 'tools', 'loader', 'subagents', 'systemPrompt']

export const Config = z.object({
  roots: z.array(z.string()).default([]),
  watch: z.boolean().default(true),
  trustHooks: z.boolean().default(false),
})

export function apply(ctx: Context, config: Config) {
  const manager = new PluginManager(ctx, config)

  // 整个加载器一个 effect：卸载时逆序清理所有外部插件
  ctx.effect(() => {
    const stop = manager.startAll()          // 扫描 roots + watch
    return () => { stop(); manager.disposeAll() }
  }, 'agent-plugin-loader: external plugins')

  // 运行时增删路径（副作用：写自己的持久化文件 + 立即注册）
  ctx.tools.register(defineTool({
    name: 'agent_plugin_add',
    description: 'Register an external agent-plugin project directory and load its capabilities.',
    parameters: { path: { type: 'string', required: true } },
    output: { schema: { type: 'object' } },
    async execute(args) { return manager.addRoot(args.path) },
  }))
}
```

Skills 适配（每外部插件一个 provider）：

```ts
const provider = {
  name: `ext:${pluginId}`,
  async list() {                                  // 每次都可能被调用，可做缓存+invalidate
    return scanSkills(join(root, 'skills')).map(s => ({
      name: s.name, description: s.description,
      invocation: { modelInvocable: true, userInvocable: true },
      provider: `ext:${pluginId}`, source: 'custom', rank: 300,
      resourceBase: { kind: 'directory', path: s.dir },
      locator: s.skillFile,
    }))
  },
  async get(candidate, { signal }) {
    const raw = await readFile(candidate.locator, { encoding: 'utf8', signal })
    return { ...candidate, content: stripFrontmatter(raw) }
  },
}
const disposeSkill = ctx.skills.registerProvider(() => provider)
```

MCP 适配（一 server 一 fiber）：

```ts
for (const [serverName, s] of Object.entries(normalized.mcpServers)) {
  const fiber = ctx.plugin(McpClient, {
    transport: s.url ? 'streamable-http' : 'stdio',
    serverName: `${pluginId}__${serverName}`,
    ...(s.url ? { url: s.url, headers: s.headers } : { command: s.command, args: s.args, env: s.env, cwd: s.cwd }),
    failOnStartupError: false,
  })
  // 卸载：fiber.dispose()（connection dispose 会关进程、注销工具）
}
```

Hooks 适配（示例：PreToolUse）：

```ts
ctx.on('tools/pre-execute', async (exec, next) => {
  const decision = await next()
  if (decision.kind !== 'allow') return decision
  const hook = match('PreToolUse', exec.tool.name)
  if (!hook) return decision
  const run = await runHook(ctx, hook, { tool: exec.tool.name, args: exec.arguments })
  return run.block ? { kind: 'deny', reason: run.reason } : decision
})
```

（`runHook` 用 `ctx.subprocess.spawn`，自己实现 cwd/env 清洗/超时/退出码。）

Subagent 适配（方案 A：preset + 自定义委托工具）：

```ts
const unregister = await ctx.agentPresets.register({
  id: `ext-${pluginId}-${agentId}`,
  name, description,
  plugins: [ { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: instructions } } /* + 工具白名单插件 */ ],
})
// 自己注册 run_agent 工具，接受 agent 名称，内部按 preset 起子会话
```

### 4.4 发现来源

第一版建议只支持本地已安装目录（不做 Marketplace / Git 下载）：

- 显式配置 `roots`（patch 里的 `config.roots`）；
- 项目级目录（如 `<workspace>/.agents/plugins`、`<workspace>/.codex/plugins`）；
- 运行时通过工具 / UI 添加的目录（持久化到自己的 JSON 或 storage，启动时 replay）。

Manifest 识别顺序建议：`plugin.json`（portable）→ `.codex-plugin/plugin.json` → `.claude-plugin/plugin.json` → `com.github.copilot/*` → 自己的 `com.deepseek.dsh/manifest.json`；能力默认位置 `skills/`、`mcp.json`/`.mcp.json`、`agents/`、`hooks/hooks.json`，允许 manifest 覆盖路径。

### 4.5 命名空间、冲突与状态

- Skill 名必须 kebab-case；跨插件重名会按 rank 决胜，建议给外部 skill 名加前缀（或在 provider 内做冲突检测并报错）。
- MCP `serverName` 要全局唯一（同一注册作用域内重复直接失败）；建议 `pluginId__serverName`，并保留原名映射。
- Tool 名同样要唯一；建议统一前缀。
- 动态挂载的 Loader 条目**不持久化**：重启后要由你的插件在 `apply` 时 replay。
- 会话历史是唯一真相源：skill catalog 一旦写入会话，移除 skill 只会在下一次快照时替换，不会抹掉历史。

### 4.6 安全

- 已安装的 Host 代码在**宿主进程内**运行，不受工作区沙箱限制（`dsh-plugin-manager/README.zh.md:31`）。你的加载器读任意路径、起任意 MCP 进程，都是高权限行为。
- Hooks 执行外部命令必须：默认关闭、逐插件显式信任、路径限制在插件目录、超时、env 清洗、禁止交互式 stdin。
- MCP stdio 子进程的环境会被清洗（去掉 `*TOKEN*`/`*KEY*`/`*SECRET*` 和 `DSH_*`），显式 `env` 才保留。

---

## 5. 问题 3：安装后主动添加路径，能否识别插件下的功能？

**能，但要分清三个层次。**

### 层次 1：把路径当作 Skill 根目录（零代码/低代码）

挂第二个 `dsh-skill-filesystem` fiber：

```yaml
- id: skill-filesystem-ext
  name: '@deepseek-ai/dsh-skill-filesystem'
  config:
    providerName: ext
    includeDefaultRoots: false
    customSkillDirs: ['E:/path/to/codex-plugin/skills']
```

改 patch → live profile 当场重组（不重启进程）；skills 下一步可见。缺点：只能吃 skills，且每加一个路径就要改一次组合。

### 层次 2：把路径当作「外部插件工程」（你的目标）

由你的插件扫描 `skills/`、`mcp.json`、`agents/`、`hooks/` 并注册。**添加路径可以做到运行时即时**：

| 动作 | 生效时机 | 需要重启 DSH？ |
|---|---|---|
| 加一个含 skills 的目录 | 下一步（pre-step 快照） | 否 |
| 加一台 MCP server | 下一次模型请求（工具表重算） | 否 |
| 加一个 Hook 监听 | 立即 | 否 |
| 加一个 Subagent 后端 provider | 立即（委托工具随 `provider-added` 挂出） | 否 |
| 加一个「角色」preset | 只影响之后创建的 Agent；stock 委托工具的 `agent_preset` 枚举是静态的 | 否（但需自建委托工具才能选到） |
| 移除以上任意一项 | 下一次请求/下一步；已写入历史的 catalog 不会回滚 | 否 |

**关键前提**：DSH 自身不会扫描任意目录，也没有「plugin path list」这种配置。扫描、解析、注册、watch、持久化，全是你的插件的职责。

### 层次 3：把路径当作一个 DSH 插件包（另一件事）

如果外部目录本身就是 Cordis/DSH 插件（有 `package.json` + 可被 import 的入口），可以用 `ctx.loader.create({ name })` 动态挂载、`remove` 卸载。但要接受：

- 条目只在内存树里，**不写 profile、重启即失**；
- 跳过版本兼容预检（`engines.dsh` 不会被检查）；
- 模块说明符要能解析（profile 或 `file://` URL），它自己 import 的 `@deepseek-ai/*` 依赖也要能解析；
- 这不是 Codex 插件工程——Codex 插件没有 DSH 入口模块，硬走这条路等于要求对方改写。

---

## 6. 问题 4：首次安装 / 卸载，是否重启一下就生效？

先给判断依据（实机）：

- **live profile**：Web/Desktop 的 `profileContext` 存在 → `dsh-base` 的 `hmr` 行启用（`disabled: !!js "!ctx.get('profileContext')"`，`config.root: []` 只监听配置）；`dsh-hmr` 监听 profile manifest + 两份 patch，串行重组合；Plugin Manager 的写操作交给它（`dsh-plugin-manager/README.zh.md:14,98`）。
- **非 live profile**：headless/sdk/acp 的 `hmr` 行被禁用（`dsh-headless/cordis.patch.yml`：`- id: hmr, disabled: true`），修改只在重启后生效；Plugin Manager 返回 `restart-required` / `nextStep: 停止 DSH 并运行 dsh plugin ...`。
- 安装成功 ≠ 激活成功：结果里的 `application`（`applied` / `failed` / `overridden` / `restart-required`）才是判据（`host-plugin.md:70`）。

### 场景矩阵（本机 Desktop，live）

| 操作 | 是否即时生效 | 说明 |
|---|---|---|
| 首次安装一个**新** Bundle（GUI 插件页 / `install_bundle`） | **通常即时** | 写 profile 清单 + 选入 bundles → 触发重组合；新包通过 HMR 激活（`host-plugin.md:70`） |
| 卸载 Bundle | **即时** | 停止插件、注销注册、逐出模块；MCP 子进程随之关闭 |
| 启用/禁用一个插件行 | **即时** | 只改组件的 `disabled`，该行 host 半区卸载/挂载 |
| 升级/替换已安装包 | **经常需要重启** | 包目录变化会报 `package-moved`；skill 说「替换已安装包需要重启以加载新的 JS 模块代际」 |
| 用 CLI 在外部 `pnpm add` | 可能要重启 | 只改依赖的 manifest 变化不会自动重组合（`dsh-hmr:118`）；HMR 只处理 patch/profile 变化 |
| 你的加载器内**新增路径** | **完全不需要重启** | 与 DSH 组合无关，只是你的插件内部注册 |
| 卸载你的加载器 | 即时 | 其全部 disposer 执行；MCP 进程关闭；skills/tools 下一次请求消失 |

### 结论

1. **重启总是有效**：profile 组合在启动时重新计算，没有任何缓存能把旧组合带过重启。
2. **但重启不是唯一手段**：本机 Desktop 是 live，新装/卸载/行开关都当场生效；只有升级替换包、headless 类 profile、或绕过 Plugin Manager 的手工 pnpm 操作，才需要重启。
3. **你的插件内部「加路径」永远不需要重启 DSH**——这是它相对于「每个外部插件都做成 DSH Bundle」的核心价值。

---

## 7. 风险与限制清单

1. **Subagent 语义错位**：没有 agent 定义注册表；角色=preset；stock 委托工具的 preset 枚举静态；新增 preset 只影响新 Agent。
2. **Hooks 无协议**：没有 `dsh-hooks-codex` 可用；事件语义与 Codex 不完全等价（尤其 `UserPromptSubmit`、可修改参数、阻断语义）；脚本执行需要自建信任模型。
3. **MCP 一实例一 server**：不能热改一个 servers 映射；每台 server 一个 fiber；重载=关闭重连。
4. **Skill 发现限制**：一层深度、kebab-case、`name`/`description` 必填、同名按 rank 决胜；外部 skill 的额外字段被忽略。
5. **注册冲突**：skill 名/provider 名/tool 名/serverName 都可能冲突；需要命名空间与显式报错。
6. **动态 Loader 条目不持久化、跳过兼容预检**；重启后必须 replay。
7. **上下文成本**：skill catalog 是会话消息；热增删会让 catalog 替换、tool 集合变化，影响 KV cache 前缀与 token。
8. **安全**：Host 代码不受沙箱限制；任意路径读取 + 任意 MCP 进程 + Hook 脚本 = 高权限面。
9. **版本敏感**：本文所有 API 以 0.2.1-rc.5 为准；插件应声明 `engines.dsh`，并在加载时做能力探测（缺服务就 `inject` 等待而不是抛错）。
10. **会话日志是唯一真相源**：插件内存状态只是派生缓存；热变更不会回写历史。

---

## 8. 建议的 MVP 路线

| 阶段 | 内容 | 验收 |
|---|---|---|
| 1 | manifest 扫描 + Skill Provider | 放一个 Codex 插件目录，DSH 下一步出现其 skills，`skill` 工具可加载 |
| 2 | MCP 挂载（stdio + http） | `mcp__<ns>__<tool>` 出现在工具表并可调用；移除后工具消失 |
| 3 | 运行时 add/remove/rescan 工具 + watch + 持久化 replay | 会话内加路径即生效；重启后自动恢复 |
| 4 | Hook 适配（pre/post tool + session） | 一个 `PreToolUse` 脚本能拒绝工具调用；可审计 |
| 5 | Subagent 映射（preset + 自定义委托工具） | 模型能按外部角色名委派，子会话带该角色指令 |
| 6 | UI/设置页（可选） | 插件页可增删路径、查看加载状态与错误 |

第一阶段只用 Skill Provider 就能验证「外部插件工程 → DSH 能力」这条链路，且完全不碰 DSH 内部，风险最低。

---

## 9. 证据索引（安装版本 0.2.1-rc.5）

| 主题 | 文件 |
|---|---|
| 启动组合 / patch 优先级 | `dsh-app-boot/README.zh.md:50-63`；`dsh/README.zh.md:37-50` |
| Bundle manifest | `dsh-package-manifest/README.zh.md:46` |
| 基础组合（hmr/skill/mcp/subagent 行） | `dsh-base/cordis.patch.yml` |
| Web 的 host/preset 分层 | `dsh-web-app/cordis.patch.yml:553-558`；`presets/standard.patch.yml` |
| 插件导出形态 / 安装 | `dsh-agent-preset/skills/cordis-plugin-development/references/host-plugin.md:57-70` |
| 扩展点选择 | `.../references/practices.md:16-22` |
| 技能注册表 | `dsh-skill/lib/index.js:119-250` |
| 技能文件系统 | `dsh-skill-filesystem/lib/index.js:30-43, 92-107, 149-187, 341-383` |
| 技能目录每步快照 | `dsh-tool-skill/lib/index.js:931-964, 1059-1076` |
| 嵌入型 Skill Provider 范例 | `dsh-skill-office/lib/index.js:58-102` |
| 工具注册 / 每步重算 | `dsh-tools/lib/index.js:2974-2983, 3055, 3119`；`dsh-agent-loop/lib/index.js:907, 953-959, 1075, 1217-1221, 1242-1259` |
| MCP 客户端 | `dsh-mcp-client/lib/index.js:96-102, 601-640, 701-716, 746-801, 823-836`；`dsh-acp/lib/index.js:216-219` |
| Subagent | `dsh-subagent/lib/types/index.js:372-404`；`dsh-tool-subagent/lib/index.js:230-256, 337-346, 498-518` |
| Agent Preset | `dsh-agent-preset/lib/index.js:13-26`；`dsh-agent-preset-registry/lib/index.js:470-521` |
| Hooks/事件 | `dsh-tools/lib/index.js:3321, 3427, 3600`；`dsh-tool-cordis/lib/types/api-catalog.js:4468-4505, 6427, 6383` |
| 动态挂载先例 | `dsh-host-directory-picker-auto/lib/index.js:128-162` |
| Loader API | `cordis-plugin-loader/src/config/tree.ts:82-94`；`src/index.ts:171-173`；`README.md:25-47` |
| HMR 与动态条目 | `dsh-hmr/README.zh.md:27, 49, 114` |
| 安装/卸载/重启 | `dsh-plugin-manager/README.zh.md:14, 31, 98-100, 142`；`dsh-client-ui-plugin-manager/README.zh.md:57, 65-69` |
| hooks bridge 未安装 | `dsh/package.json:110-116`（devDependencies），安装目录无对应包 |
| 本机 profile | `C:\Users\ZhangXing\.dsh\profiles\desktop\package.json`（`patchReload: "live"`） |
