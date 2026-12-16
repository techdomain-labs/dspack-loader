# 04 · Agents

本文说明 dspack 的 agent 如何被载入、模型如何发现它们、两种调用入口如何启动子会话，以及
`expose`、`tools`、`model` 和 `maxDepth` 各自影响哪一层。

实现依据：[`lib/agents.js`](../lib/agents.js)、[`lib/loader.js`](../lib/loader.js)、
[`lib/tools.js`](../lib/tools.js)、[`gate.js`](../gate.js)，以及本包验证基线
DSH `0.3.0-rc.1` 的 `dsh-tools` / `dsh-agent` / `dsh-subagent` 契约。

## 结论速览

| 问题 | 结论 |
|---|---|
| 加载后模型怎么知道有这个 agent？ | `dspack_delegate` 的**工具描述**由加载器动态生成，内有 `Available agents:` 表，列出所有已加载可委派 agent 的完整引用、`expose`、`description` 和包名 |
| `expose: session` 的模型可见面 | 除了出现在上表，还注册为 Agent Preset；用户以该模式新建会话后，正文成为系统提示中的 persona，按 `tools` 配置挂载/裁剪工具 |
| `expose: subagent` 的模型可见面 | 不出现在会话模式选择器；父会话模型只在 `dspack_delegate` 的工具说明中看到它。完整 instructions 只在子会话创建后注入子会话，不进入父会话上下文 |
| 每个 agent 是单独的工具吗？ | 不是。所有 agent 共用全局的 `dspack_delegate`；agent 本身只作为该工具说明中的一项 |
| 没有可委派 agent 时？ | 不注册 `dspack_delegate`、`dspack_send_message`、`dspack_list_conversations`；新增 agent 后重新注册，集合变化时替换工具定义 |
| 可以只说短名吗？ | 自然语言可以，例如“让 fixer-test 检查……”；模型看到说明后应补全为 `<packId>/<name>`。工具参数只接受**完整引用**，没有短名解析或模糊匹配 |
| 怎么启动子会话？ | `dspack_delegate` 和 `/dspack delegate` 最终都调用 `manager.delegate()`，再调用 `ctx.subagents.startActivation({ provider: 'spawn', … })` |
| 怎么在同一个子会话里继续？ | 用 `dspack_send_message` 传 `agent` + `subagentId` + `message`；`dspack_list_conversations` 列出已有可继续会话；每次都调用 `dspack_delegate` 只会新建会话 |
| 调用会等子代理做完吗？ | 不会。`startActivation` 接受后立即返回 `accepted` 与子会话 id；结果之后由 DSH 以完成通知送回父会话 |

## 总体链路

```text
pack/com.deepseek.dsh/agents/<name>.agent.md
  │ discoverAgents → readAgentFile → PackState.agentDefinitions（两类都有）
  ├─ expose: session → ctx.agentPresets.register(id = <packId>.<name>)
  └─ 两类都进入 agentIndex：key = <packId>/<name>
        │ refreshAgentIndex
        ▼
  syncDelegationTools → 生成 dspack_delegate 描述中的 Available agents，并注册续聊工具
        │
        ├─ 模型：看到工具定义 → 选择调用 dspack_delegate { agent, prompt }
        └─ 人：输入 /dspack delegate <packId>/<name> <prompt>
                              │
                              ▼
                       manager.delegate
                              │
                              ▼
                 ctx.subagents.startActivation
                              │
                 ┌────────────┴─────────────┐
                 ▼                          ▼
       expose: session               expose: subagent
       传 agentPreset                不传 agentPreset
       DSH 按专用 preset 组合        继承父会话当前组合
                                       agent/created → 注入正文、裁剪/guard
```

## 1. 加载：从文件到可委派索引

### 发现与校验

- 路径来自 `com.deepseek.dsh/manifest.json` 的 `capabilities.agents.paths`，默认
  `com.deepseek.dsh/agents`。只扫一层，读取 `*.agent.md`。
- 文件名去掉 `.agent.md` 必须等于 frontmatter 的 `name`；`name` 为 kebab-case。
- `description` 和正文 instructions 都必填。`expose` 省略时默认 `subagent`；
  `tools` 省略时使用默认工具选择；`model` 可省略。
- 无效文件记 `agent.invalid` 诊断并跳过；同一个包内重名时保留先发现的定义。
- `expose` **只控制是否注册人类可见的会话模式 preset**，不控制能否被委派。两种
  `expose` 都进入 `agentIndex`，都会出现在 `dspack_delegate` 的说明里。

### `agentIndex` 的入选条件与刷新

`refreshAgentIndex()` 遍历所有已登记包的运行状态，只有同时满足以下条件才把该包的
已发现 agent 加入索引：

1. 包已成功解析且未禁用（`record.enabled !== false`）；
2. 记录的授权中 `capabilities.agents === true`；
3. 包清单里 agents 能力没有被关闭（`parsed.capabilities.agents.enabled === true`）。

索引键是完整的 `<packId>/<name>`，值是 `{ definition, packId, packName, state }`。
`packId` 是规范化后的包 id（规则见 [SPEC.md](../SPEC.md) 的根清单一节），不是
展示标题。`packName` 是展示名，仅附带在工具说明的 `[pack …]` 末尾。

以下时机会重建索引并同步工具说明：

- 插件启动完成首次对账后；
- `/dspack add`（含重新授权）成功登记后；
- `/dspack rescan` 重读一个或全部包后；
- `/dspack enable` / `/dspack disable` 之后；
- `/dspack remove` 删除后。

`rescan` 会先卸载旧能力再重新加载；`disable` 或删除包会把它从索引移除。agents 授权
不在 `needs-review` 的停用范围内，所以指纹漂移时已授权的 agents 仍可被读取和
委派；MCP 工具的情况要看 [03-mcp.md](03-mcp.md) 的指纹规则。

## 2. 模型是怎么看到的

### 2.1 `dspack_delegate` 的动态工具说明

加载器不创建 `fixer-test` 这样的独立工具。它只维护一个 `dspack_delegate`，每次
`agentIndex` 变化时由 `syncDelegationTools()` 生成新的说明：

```text
Run one agent declared by a dspack pack as a child session and return its durable child id.
The child receives the task and its own instructions; you receive the result later, not its intermediate steps.
...
Available agents:
- acme-review/fixer-test (subagent): Review code changes for defects and missing tests. [pack Acme Review]
- acme-review/reviewer (session): ... [pack Acme Review]
```

每一项的三段来源是：

- `<packId>/<name>`：索引键，也是工具 `agent` 参数唯一接受的形式；
- `(session)` / `(subagent)`：文件里的 `expose`（默认 `subagent`）；
- `: <description>`：frontmatter 的 `description`，不是 instructions 正文。

如果新的索引与上一次生成的说明文本相同，不重复注册；不同则撤销旧的
`dspack_delegate` 并注册新定义。索引为空时只撤销、不注册，因此没有可委派 agent 时
模型工具表里没有这个工具。

**模型看到的是工具的 name、description 和 JSON 参数 schema，不是加载器的内部表。**
DSH 0.3.0-rc.1 在**每个模型步骤开始前**读取该 agent 当前可见的工具定义；工具在
模型响应期间被注册或替换，要到下一次模型步骤才生效。前提是当前会话的工具范围没有
裁掉 `dspack_delegate`，例如声明了严格 `tools` 的 preset 可能看不到它。模型可以在
同一份工具说明里读到所有 agent 的完整引用；通常不需要先调用 `dspack_list`。

工具参数如下：

```json
{
  "agent": "acme-review/fixer-test",
  "prompt": "Read README.md and list spelling mistakes, one per line. Do not edit files."
}
```

`agent` 的 schema 说明明确写着 `<packId>/<name>, exactly as listed in the description`。
`delegate()` 用 `agentIndex.get(ref)` 精确查找：

- 自然语言里的 **“fixer-test”可以是短名**；模型从工具说明中取完整引用后调用工具。
  这是模型的理解与选择行为，不是工具支持短名。
- 真正传入的 `agent` 必须是 `<packId>/<name>`；不存在别名、大小写归一或只按 `name`
  查找。
- 传 `"fixer-test"` 会得到错误：
  `unknown agent "fixer-test"; available: acme-review/fixer-test`。
- 多个包都有同名 agent 时，短名在自然语言中有歧义；应明确说包名或完整引用。

### 2.2 三种“看到”要区分

| 内容 | 谁看到 | 何时看到 |
|---|---|---|
| `dspack_delegate` 的 `Available agents:` 列表 | 父会话里能使用 `dspack_delegate` 的模型 | 索引/tool 定义同步后的下一次模型步骤 |
| `expose: session` 的正文与工具表 | 选择了该 preset 并新建的会话模型 | 会话按该 preset 组合后；正文成为 persona 提示，不是用户消息 |
| `expose: subagent` 的完整 instructions | 被启动的子会话模型 | `agent/created` 注入后、子会话第一次模型步骤前 |

工具说明里只放 `description` 等元数据，**不会放 instructions 正文、完整 `tools`
名单或模型参数**。这些内容要么在选中 preset 后由 DSH 组合进该会话，要么只在创建子会话
时注入子会话。

## 3. `expose: session`：会话模式 preset

### 注册什么

`loadAgents()` 解析完包里的定义后，为每个 `expose: session` 的 agent 调用：

```js
await ctx.agentPresets.register({
  id: '<packId>.<name>',      // 例如 acme-review.reviewer
  name: '<name>',             // 选择器里的名字
  description: '<description>',
  order: 100,
  plugins: [/* 见下 */],
})
```

`description` 用于 preset 卡片与委派工具说明，不自动变成指令。注册后回读
`ctx.agentPresets.resolve(preset.id)`；若结果带 `broken`，加载器记
`agent.invalid` 诊断（`preset … failed to activate: …`），其它能力和包继续工作。

### preset 里到底组合了什么

`buildSessionPreset()` **按标准预设的结构主动构造插件行**，不是在运行时引用
`standard` 再修改它。固定部分包括：

1. `@deepseek-ai/dsh-persona`：`config.prefix` 是 agent 正文。模型在系统提示的
   `deployment:persona-prefix` 段收到它；这不是一条 user 消息。
2. `@deepseek-ai/dsh-agent-instructions`（`maxBytes: 65536`）和
   `@deepseek-ai/dsh-time-context`。
3. 隔离的 compaction 组（`compaction-basic`、`command-compact`、
   `tool-result-pruner`）；不隔离会因服务泄漏导致 preset 激活失败。
4. 按 `tools` 选择的工具插件行，例如 `fs` → `dsh-tool-fs`；`shell` 同时列出
   `dsh-tool-bash` / `dsh-tool-pwsh` 并按平台禁用另一个；`skill` 还会挂
   `dsh-skill-filesystem`。`TOOL_NAMES` 的抽象名到 allow 名映射见第 7 节。
5. 仅当 `tools` **显式出现**在 frontmatter 中时，最后追加一行 `dspack-gate`
   （`@techdomain-ai/dspack-loader/gate`），`allow` 来自 `TOOL_NAMES` 映射；声明了
   `mcp` 时再加入**本包**的 MCP 工具名。映射与 DSH 0.3.0-rc.1 实际工具名的差异
   见第 7 节。

`gate.js` 在 preset scope 上调 `ctx.tools.restrict({ deny })`，并在 `tools/change`
时重算 deny 集合：它用无参 `ctx.tools.getAll()` 取得**无作用域的全局工具视图**，
把这些名字里不在 allow 的列为 deny；之后新注册的全局工具也会被重算进去。这个
deny 集合不含 preset 自己工具行注册的名字（`dsh-tool-fs` 的 `apply_patch` 等不在
无作用域全局列表里），所以那些工具行仍向该 preset 的 Agent 提供实际工具。不要把
它理解成“`restrict` 对 preset 自己的行无效”；这里是 gate 生成的 **deny 名单范围**
没有覆盖那些名字。

### `tools` 省略与显式声明的区别

- **显式声明 `tools`**（包括空数组）：preset 只主动挂所选的工具行，并追加 gate；
  继承来的**全局**工具中不在 allow 的名字会进入 gate 的 deny 集合。例如
  `tools: [fs, todo, mcp]` 的 allow 是 `TOOL_NAMES` 给出的 `read` / `write` /
  `edit`、`todo_write` 和本包的实际 MCP 工具名；`dspack_delegate` 等不在 allow
  的全局工具在该 preset 会话中不可见。preset 自己挂载的 `dsh-tool-fs` 行仍会
  提供 `apply_patch` / `read_image`，它们不依赖这个 allow 名单（见第 7 节的漂移）。
- **省略 `tools`**：`resolveToolSpec()` 选择 `DEFAULT_AGENT_TOOLS`（抽象词表全部，
  但不含 `mcp`），preset 会挂这些工具行，**不追加 gate**。因此它仍继承全局工具；
  “默认集”描述的是它主动挂载的行，不是对继承工具的完整白名单。这个默认选择本身
  不把 MCP 工具加入 preset 的工具行；但因为没有 gate，继承来的全局 MCP 工具是否
  可见仍由父作用域决定。需要把 `mcp` 纳入 preset 自己的 allow 集时，应显式声明。

### 会话中模型看到什么

DSH 的 Agent Preset 负责选择工具、提示段和技能，描述项本身不产生提示。用户以
`<packId>.<name>` 开新会话或让 DSH 用该 preset 建子会话后，模型收到 preset 的
persona 正文与工具 schemas。DSH 在**新创建的 Agent** 上使用当前 revision；已经存在的
live Agent 保留创建时的组合。因此包更新后，已有会话不会中途改写系统提示，新建会话
或新委派的子会话才用新定义。卸载/重扫描会注销旧 preset 定义、注册新定义，DSH 在
旧 revision 不再被引用后回收它。

## 4. 两种调用入口，同一条启动路径

### 4.1 模型工具：`dspack_delegate`

1. 父会话模型从动态工具说明中选一个 `agent`，并给出完整、自包含的 `prompt`。
2. `delegateTool()` 把调用交给 `manager.delegate(args, exec)`；父 Agent 取自
   `exec.agent`，取消信号取自 `exec.signal`。

### 4.2 人手命令：`/dspack delegate`

`/dspack delegate <packId>/<name> <prompt>` 与短形式
`/dspack-delegate <packId>/<name> <prompt>` 都由加载器的命令 handler 执行：

1. 对 `rawInput` 做 `trim()`，按第一个空白切成 `ref` 与剩余 `prompt`；
2. 任一为空直接报用法错误（`ref` 为空或 prompt 为空）；
3. 调用 `manager.delegate({ agent: ref, prompt }, { agent: invocation.agent, signal: new AbortController().signal })`。

它不经过模型决策，由人直接触发；仍然只接受完整的 `<packId>/<name>`，不会自动补
包 id。自然语言、`dspack_delegate` 工具和这条斜杠命令最后走的是同一个
`manager.delegate()`，所以查找、校验、子会话身份、返回和错误一致。

### 4.3 `manager.delegate()` 做的每一步

1. `agent` / `prompt` 转字符串；`agent.trim()` 后必须非空，`prompt.trim()` 后必须非空。
2. 在 `agentIndex` 中按完整引用精确查表；查不到时错误里列出排序后的可用引用。
3. 要求调用上下文带父 Agent（`exec.agent`），并要求 `ctx.subagents` 服务存在。
4. 生成本次激活的 `childId = randomUUID()`。
5. 仅对 `expose: subagent` 在 `pendingChildren` 放入
   `{ definition, packId, mcpTools }`，后面靠这个 id 把 DSH 的 `agent/created`
   匹配回本次定义；`session` 不经过这条注入路径。
6. 调用 `ctx.subagents.startActivation(...)`，传入**扁平的**激活规格（DSH `0.3.0-rc.1`）：

```js
const activation = await ctx.subagents.startActivation({
  provider: 'spawn',
  label: `${packId}/${definition.name}`,
  childId,
  prompt: [{ type: 'text', text: prompt }],
  parent,
  maxDepth: 1,
  ...(definition.expose === 'session'
    ? { agentPreset: `${packId}.${definition.name}` }
    : {}),
  ...(definition.model === undefined ? {} : { agentOptions: definition.model }),
  signal: exec.signal,
  delivery: 'parent',
})
```

7. 返回下面的接收结果（不是子会话的最终答案）：

```json
{
  "subagentId": "<activation.childId>",
  "agent": "<packId>/<name>",
  "status": "accepted"
}
```

> `prompt`、`parent`、`maxDepth`、`agentPreset`、`agentOptions` 在 DSH `0.3.0-rc.1`
> 是顶层字段；不要再包进 `request`（那是旧版契约，本仓库 0.4.0 已适配）。

### 4.4 `provider: 'spawn'` 创建了什么样的子会话

- 用的是 **spawn**，不是 fork：子会话是一个**全新的空对话**，不会把父会话的历史
  消息带给模型。它继承父会话的工作目录、模型默认选择等；frontmatter 的 `model`
  有值时以 `agentOptions` 覆盖对应项。
- 任务作为子会话唯一的初始 user 消息，由 DSH 带上父 agent 的发送者前缀交给子模型；
  prompt 必须自包含，不能假设子代理看过父会话。
- 省略 `name`（本加载器没有传），子会话由 DSH 按其规则命名；加载器返回的是
  `subagentId`。`label` 只是把 `<packId>/<name>` 留在子会话的目录信息里。
- `delivery: 'parent'`：子会话完成后，DSH 把完成通知与最终文本送回父会话，父会话
  仍在线时即使空闲也会因此收到一次新消息/请求。调用工具的当次响应只拿到 `accepted`。
- `maxDepth: 1` 是**这一次启动**交给 DSH 的绝对深度上限：DSH 在创建这个 child 时
  检查它的计算深度是否不超过 1，不满足就拒绝 `DEPTH_EXCEEDED`。这个值只限制本次
  创建的 child，不会变成子会话之后所有委派调用的持久上限。子会话之后调用继承来的
  原生 `subagent` / `subagent_fork` 时，上限来自那些工具自己的配置或 Host
  `subagent.maxDepth` 设置（默认 1，用户可以调高）。**`workflow` 是例外**：DSH
  0.3.0-rc.1 的 `dsh-workflow-ptc` 启动其子会话时不传 `maxDepth`，`dsh-tool-workflow`
  也没有深度检查，因此它不受这个设置的限制。调用 `dspack_delegate` 则每次都重新传
  `maxDepth: 1`，会因深度 2 超限被拒绝。

### 4.5 续聊已有子会话：`dspack_send_message` 与 `dspack_list_conversations`

**`dspack_delegate` 每次都新建会话**：同一个 agent 再调用一次也是新的 `childId` 与
空对话，不会自动带上一轮的上下文。要在同一个子会话里反复做事，用
`dspack_send_message` 传已有 `subagentId`；想另起一件事就再用 `dspack_delegate`
开新会话。模型按用户的话（“继续刚才那个”还是“另开一个”）选工具。

两个新工具只在存在可委派 agent 时与 `dspack_delegate` 一起注册（同一个
`syncDelegationTools()`），没有新的斜杠命令：

| 工具 | 参数 | 作用 |
|---|---|---|
| `dspack_list_conversations` | `agent?`（`<packId>/<name>` 过滤）、`limit?`（默认 50） | 列出当前已加载 dspack agent 的可继续子会话 |
| `dspack_send_message` | `agent`、`subagentId`、`message` | 给已有子会话再发一条消息 |

`dspack_list_conversations` 调用 `ctx.subagents.listDescendants(parent.id, signal)`，
只保留同时满足这些条件的行：`kind: 'child'`、`mode: 'continuable'`、`label` 是
`agentIndex` 里的完整 dspack 引用。返回
`{ conversations: [{ subagentId, agent, name?, activity }], total }`，顺序是 DSH
catalog 顺序；`activity` 为 `running` | `inactive`。它不恢复、不创建任何 Agent。
已卸载（不在 `agentIndex`）的 agent 的旧会话不再列出，也不能经本工具继续。

`dspack_send_message` 先做与列表相同的归属校验：目标必须在**当前调用方**的 catalog
里、可继续、且 `label` 等于传入的 `agent`；否则拒绝且不发送。然后调用：

```js
const messageId = await ctx.subagents.sendMessage(
  parent,
  subagentId,
  [{ type: 'text', text: message }],
  { signal },
)
```

- 运行中的子会话在下一步收到（steer）；空闲或已结束的子会话开始新一轮，必要时由
  DSH 冷恢复它持久化的 Session。DSH 进程重启后同样可恢复。
- 返回 `{ subagentId, agent, status: 'accepted', messageId }`，只是接收确认；回复和
  `dspack_delegate` 一样会在稍后作为完成通知回到本会话。
- 不新建会话、不改写会话的工具范围；消息发送仍受 DSH 的树权限、容量与 session
  持久化约束（父会话的树根需在线）。

## 5. `expose: subagent`：子会话创建后如何注入

`subagent` 是默认值，**不注册 Agent Preset**，也不出现在会话模式选择器。加载时它只
被放进 `agentIndex`；父会话模型能从 `dspack_delegate` 的说明里看到引用和
`description`，但看不到正文。

`manager.delegate()` 完成上面的 `startActivation` 调用后，DSH 创建本地子 Agent。
DSH 的 `agent/created` 是 **serial 且会被等待**的事件，会在释放子会话排队输入前等
监听器完成。加载器在 `installChildInjection()` 中监听它：

1. 新建：用 `agent.id` 在 `pendingChildren` 里取本次记录；匹配后删除并调用
   `injectChild(pending, agent)`。
2. 冷恢复：没有 pending 且事件 `source === 'resume'` 时，读取该 Session 的
   `subagent` 投影（`mode: 'continuable'` 的 `label`），用它在 `agentIndex` 里找回
   当前 dspack 定义并调用 `injectChild`。`expose: session` 的子会话 header
   `agentPreset` 等于自己的 `<packId>.<name>`，由 DSH 按 preset 恢复，这里跳过
   （子代理模式也会记录父方 preset，不能只看该字段是否存在）。冷恢复按当前索引的
   定义重新注入。
3. 其它来源的 Agent 与其它 `source` 不做任何事。
4. 通过 `agent.ctx.inject(['tools', 'systemPrompt'], childCtx => …)` 在子作用域注册：

```js
childCtx.systemPrompt.section({
  name: `dspack:${packId}:${definition.name}`,
  order: 1,
  text: definition.instructions,
})
```

这段 section 只进入该子会话的系统提示。因为此时 preset 已是父会话当前组合（没有传
`agentPreset`），正文会**叠加**在父组合的 prompt 之上；它不进入父会话的上下文，也
不是父会话的工具说明。

子会话的输入在 serial 监听器完成前保持排队，因此第一次模型步骤已经能看到注入后的
正文与工具范围。子 Agent 被销毁时，`agent/disposed` 清理 pending 记录，注入的 fiber
随子作用域释放；加载器退出时也销毁自己持有的 child fiber。

### 工具裁剪与防再委派的实际边界

`injectChild()` 在注册完 prompt section 后分两种情况：

- **`tools` 省略**：代码在 `if (!definition.toolsListed) return` 处直接返回，不做
  `restrict`，也不安装 `guard`。子会话继承父会话当前 preset 的工具；唯一明确施加的
  创建时约束是激活规格里的 `maxDepth: 1`。它只检查本次创建的子会话，不写成子会话
  的持久策略：之后子会话调用继承的原生 `subagent` / `subagent_fork` 时，用那些
  工具自己配置或 Host 的深度上限（默认 1，可调高）；`workflow` 在 DSH
  0.3.0-rc.1 启动子会话时不传 `maxDepth`，所以即使 Host 深度设置保持默认，它也能
  从 depth 1 的子会话启动更深一层；只有再次调用总是传 `maxDepth: 1` 的
  `dspack_delegate` 才必定在深度 2 被拒。因此在 `tools` 省略时，没有“本加载器已经
  禁止子代理继续委派”的一般保证；委派工具也可能仍在工具表里。
- **`tools` 显式声明**（含空数组）：计算 allow 集为 `TOOL_NAMES` 映射出的名字，声明了
  `mcp` 时再加上 `pending.mcpTools`（委派当时本包已挂载的 MCP 工具名）。再过滤为
  `childCtx.tools.get(name, agent)` 存在的名字；**过滤后非空**才调用
  `childCtx.tools.restrict({ allow })`。过滤后为空时跳过 restrict（不会“全禁”）。
  随后无论 restrict 是否调用，都会安装同步 guard，拒绝
  `subagent`、`subagent_fork`、`workflow`、`dspack_delegate`，返回原因
  `dspack agent "<packId>/<name>" may not delegate`。

guard 是 `restrict` 的**补充保险**，不是唯一能挡住委派工具的机制：DSH 的
`restrict` 会过滤 agent 继承到的工具，包括 preset 层注册的 `subagent` /
`subagent_fork`，以及加载器在 Host 插件 ctx 注册、由子作用域继承的
`dspack_delegate`。显式 `tools` 且 `restrict` 成功时，这四个名字已从可见工具表
隐藏；guard 在 `restrict` 被跳过（`allow` 全都不可用时）或调用抛错时仍可在调用层
同步拒绝。**当前实现中 guard 只在 `tools` 显式声明时安装**；省略 `tools` 时没有
guard，且 `maxDepth: 1` 只约束本次创建，不能当作子会话永久的防再委派策略。详见
[11-gaps.md](11-gaps.md) 的 F 节。

## 6. 生命周期与生效时机

| 动作 | 会话模式（`session`） | 子代理模式（`subagent`） | `dspack_delegate` 说明 |
|---|---|---|---|
| 加载包 | `agentPresets.register` 挂载 preset；失败记诊断 | 只记录定义并进入索引 | 重建索引后同步，下一次模型步骤可见 |
| 新会话选择 | 用户可在模式选择器选 `<packId>.<name>`；新 Agent 使用当前 revision | 不可见 | 两类都在说明的 `Available agents` 中 |
| 委派 | 传 `agentPreset`，DSH 用该专用 preset 组合子会话 | 继承父组合；`agent/created` 匹配并注入 | 同上；每次调用精确查索引 |
| `rescan` | 注销旧 preset、注册新定义；已有 live Agent 保留旧 revision | 替换定义；下一次委派使用新定义 | `refreshAgentIndex()` → `syncDelegationTools()` |
| `disable` / 卸载 | 注销 preset，从索引移除 | 从索引移除；不再可委派 | 描述更新；无剩余 agent 时撤销工具 |
| `enable` | 重新注册 preset | 重新进入索引 | 重新生成说明 |

`dspack_delegate` 的说明变更来自加载器主动重注册，不会让正在生成的同一轮回答中途
改变工具；DSH 每个模型步骤只使用该步骤开头捕获的工具范围。

## 7. 文件格式与工具映射

路径：`com.deepseek.dsh/agents/<name>.agent.md`。`name` 必须等于去掉 `.agent.md`
的文件名。

```markdown
---
name: reviewer
description: Review code changes for defects and missing tests.
model:
  provider: deepseek-official      # 可选
  model: deepseek-flash            # 可选，省略继承父会话
  reasoning-effort: high           # 可选
tools: [fs, fs_search, shell, todo, ask_user, skill, mcp]
expose: session                    # session | subagent，默认 subagent
---

You are a code reviewer. ...
```

| 字段 | 必填 | 规则 |
|---|---|---|
| `name` | 是 | kebab-case，且必须等于文件名去 `.agent.md` |
| `description` | 是 | preset 卡片与委派工具说明里的用途描述 |
| 正文 | 是 | instructions；`session` 作为 persona prefix，`subagent` 作为子上下文 prompt section |
| `model` | 否 | `{ provider?, model?, reasoning-effort? }` → `agentOptions: { provider?, model?, reasoningEffort? }` |
| `tools` | 否 | 抽象工具名数组；省略时选择 `DEFAULT_AGENT_TOOLS`（逻辑见第 3、5 节） |
| `expose` | 否 | `session` / `subagent`，默认 `subagent` |

只接受下列抽象工具名；写未知名字会使该 agent 文件校验失败。`lib/agents.js` 的
`TOOL_NAMES` 决定加载器写进 `gate` / `restrict` 的 allow 名单；它**不是**从 DSH
当前挂载的工具包动态读取的。下表同时列出 DSH `0.3.0-rc.1` 对应工具包实际注册的
工具：

| 抽象名 | `TOOL_NAMES` 写进 allow 的名字 | DSH `0.3.0-rc.1` 实际注册的模型工具 |
|---|---|---|
| `fs` | `read` `write` `edit` | `read` `write` `edit` `apply_patch`（默认随 `edit` 开启）；挂载 attachments 时还有 `read_image` |
| `fs_search` | `glob` `grep` | `glob` `grep` |
| `shell` | `pwsh`（Windows）/ `bash`（POSIX） | `pwsh` / `bash` |
| `jobs` | `job_output` `job_list` `job_kill` | `job_output` `job_list` `job_kill` |
| `schedule` | `schedule_create` `schedule_list` `schedule_delete` `schedule_update` | `schedule_create` `schedule_list` `schedule_view` `schedule_edit` |
| `skill` | `skill` | `skill` |
| `goal` | `get_goal` `create_goal` `update_goal` | `get_goal` `create_goal` `update_goal` |
| `todo` | `todo_write` | `todo_write` |
| `ask_user` | `ask_user_question` | `ask_user_question` |
| `web` | `web_search` `web_fetch` | `web_search` `web_fetch` |
| `present` | `present` | `present` |
| `mcp` | 无静态名字；展开为本包全部 MCP 工具（`mcp__<serverName>__*`） | 同左，来自已挂载 MCP servers |

**当前实现有两处已经与 DSH 0.3.0-rc.1 漂移**，上表不是笔误：

- `fs`：`dsh-tool-fs` 实际会提供 `apply_patch`，有 attachments 时还提供
  `read_image`，但 `TOOL_NAMES.fs` 没有列它们。
- `schedule`：实际四个工具是 `schedule_create` / `schedule_list` /
  `schedule_view` / `schedule_edit`；`TOOL_NAMES.schedule` 仍列着不存在的
  `schedule_delete` / `schedule_update`。

这会造成两种不同结果：

- **`expose: session`**：preset 的工具行挂载的是整个 DSH 插件（如
  `@deepseek-ai/dsh-tool-fs`），其所有实际工具都在 preset 自己的作用域注册。gate
  的 deny 名单只来自无作用域的全局工具名，不含 `dsh-tool-fs` 自己注册的工具名，
  所以 `tools: [fs]` 仍能看到 `apply_patch` / `read_image`（后者在挂载持久
  attachments 时注册，模型 route 不理解图片时调用会失败），`tools: [schedule]`
  仍能看到实际的四个 schedule 工具。allow 里缺失或多余的名字不影响这些自己挂载的
  行。
- **`expose: subagent`**：`tools` 显式时，子会话用映射结果去
  `restrict({ allow })`，并先过滤掉当前不存在的名字。于是 `tools: [fs]` 的子会话
  会被漏掉 `apply_patch` / `read_image`；`tools: [schedule]` 只剩真实存在的
  `schedule_create` / `schedule_list`，漏掉 `schedule_view` / `schedule_edit`。
  这是需要后续单独处理的实现缺口，见 [11-gaps.md](11-gaps.md) 的 F 节。

`DEFAULT_AGENT_TOOLS` 就是上表抽象名去掉 `mcp`；它不包含 `subagent`、
`subagent_fork`、`workflow`、`plugin_manager`、`run_code` 等词表外的工具。但请结合
第 3、5 节理解它实际作用在哪一层，尤其是省略 `tools` 时继承工具的边界。

## 8. 限制与排查

- **短名不解析。** 工具和斜杠命令都只查完整的 `<packId>/<name>`。报错里的
  `available:` 是当前索引中的全部完整引用；先看它有没有该 agent，再检查拼写和包 id。
- **工具不在模型表里。** 确认包已启用、agents 已授权、agent discover 未报
  `agent.invalid`。若当前会话是加载器用显式 `tools` 建出的 preset 或子代理，
  `dspack_delegate` 不在抽象词表里，会被 `restrict` 裁掉，这是预期行为，应换一个
  工具范围包含它的父会话发起委派。新加入或重扫后的定义要等索引刷新、工具重注册后
  的下一次模型步骤。
- **preset 失败。** `session` agent 的 preset 注册会回读 `broken` 并记
  `agent.invalid`；模型或工具配置问题不会阻止其它能力加载，但该 preset 不可用。
- **`model` 不预检 route。** 写错的 provider/model 会在子会话第一次请求时由 LLM
  层失败；生成 `agentOptions` 时只保留非空字符串，`reasoning-effort` /
  `reasoningEffort` 均可接受。非法形状的 `model`（例如字符串或数组）当前会被
  静默忽略、按默认模型处理，而不是在加载期报错。
- **spawn 不带父对话。** 需要父会话上下文时，应在 `prompt` 里明确给出；任务结果只在
  子会话结束后回到父会话，不会把子会话的完整工具输出和推理过程带回来。
- **续聊只认当前已加载的 dspack agent。** `dspack_send_message` 与
  `dspack_list_conversations` 通过 `listDescendants` 读调用方的 subagent catalog，
  并按 `agentIndex` 过滤；`label` 匹配不到当前定义、agent 被禁用/卸载或会话不是
  `continuable` 时，列表不显示，发送会被拒绝。`listDescendants` 依赖 DSH 的
  session query / catalog 服务，缺失时工具返回错误而不是猜测目标。
- **省略 `tools` 的再委派边界。** 显式 `tools` 时有 guard；省略时既无 guard 也无
  `restrict`。本加载器传给 `startActivation` 的 `maxDepth: 1` 只约束本次创建的
  child，不是持久策略；继承的 `subagent` / `subagent_fork` 按自己的配置/Host
  设置判断（默认 1，可调高），`workflow` 则不传 `maxDepth`、默认设置下也能从
  depth 1 继续起子会话，只有 `dspack_delegate` 因为每次固定传 1 而必定在深度 2
  被拒。详见 [11-gaps.md](11-gaps.md) 的 F 节。
- **工具名映射漂移。** `lib/agents.js` 的 `TOOL_NAMES` 对 `fs` 和 `schedule`
  落后于 DSH 0.3.0-rc.1：session preset 自己挂整个插件，gate 的 deny 名单不含
  这些行注册的名字，所以通常不受影响；但 subagent 显式 `tools` 的 allow 会漏掉
  真实的 fs / schedule 工具。详见第 7 节和 [11-gaps.md](11-gaps.md) 的 F 节。
- **并发与长任务。** `startActivation` 接受后立即返回，父会话不必同步等待；DSH 负责
  子会话的后台运行、完成通知和清理。需要多个独立结果时，应分别调用并等结果到齐
  后再汇总。

## 9. 源码与验证索引

- 解析、工具映射、preset 构造：[`lib/agents.js`](../lib/agents.js)、[`tests/agents.test.mjs`](../tests/agents.test.mjs)
- 索引、动态工具注册、`delegate()`、`sendMessage()`、`listConversations()`、
  `agent/created` 注入（含 resume）：[`lib/loader.js`](../lib/loader.js)
- 三个委派/续聊工具的 schema 与说明生成：[`lib/tools.js`](../lib/tools.js)
- 委派、续聊、列表与冷恢复注入的假 ctx 测试：[`tests/delegation.test.mjs`](../tests/delegation.test.mjs)
- preset 全局工具 deny 门禁：[`gate.js`](../gate.js)
- 缺口、验证状态：[`docs/11-gaps.md`](11-gaps.md)
- 命令与输出示例：[`docs/08-surface.md`](08-surface.md)
