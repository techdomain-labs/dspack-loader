# 04 · Agents

dspack 的 agent 有两种**暴露级别**（`expose`）。先说最容易误解的一点：

## expose 只决定可见性，不决定能否委派

> `expose` 只决定“人类能不能直接选它为会话模式”，不决定“能不能被委派”。
> 两种 agent 都可以被 `dspack_delegate`（或 `/dspack delegate`）调用。

| `expose` | 出现在会话模式选择器 | 可被 `dspack_delegate` 调用 | 加载模式 |
|---|---|---|---|
| `session` | 是（Agent Preset `<packId>.<name>`） | **是** | 注册 preset + 进入委派索引 |
| `subagent` | 否 | 是 | 不注册任何可见东西，`agent/created` 时注入 |

所以样例里的 `acme-review/reviewer`（`session`）**既能**被用户选为会话模式，
**也能**作为子代理被委派（`dspack_delegate` 里它同样会出现）。

## 会话模式（`expose: session`）

**加载模式**：注册一个 Agent Preset，`id = <packId>.<name>`。用户可以在会话模式
选择器里直接以它开会话，模型也可以通过 `dspack_delegate` 委派给它。

Preset 的组成 = **standard 组合为模板**，做三件事：

1. 把 `dsh-persona` 的 `prefix` 换成 agent 正文（persona）；
2. 按 `tools` 词表保留/删除工具行（`fs`、`fs_search`、`shell`、`jobs`、`schedule`、
   `skill`、`goal`、`todo`、`ask_user`、`web`、`present`），
   委派类（`subagent`/`subagent_fork`/`workflow`）与 `plugin-manager` 不注入；
3. 保留 compaction 组（`isolate: {compaction, toolResultPruner}`），
   否则 preset 会因“服务泄漏”挂载失败。

若 `tools` **显式给出**，最后追加一行 gate：

```yaml
- id: dspack-gate
  name: '@techdomain-ai/dspack-loader/gate'
  config: { gate: { allow: [<解析后的真实工具名>] } }
```

`gate.js` 在 preset scope 上 `ctx.tools.restrict({deny})`：把**继承来的**全局工具
里不在 allow 名单的挡掉，而 preset 自己那几行工具不受影响。
`restrict` 只过滤“继承层”，这正是我们想要的边界。

`tools` 省略时 = 默认集（词表全部，`mcp` 除外），此时不注入 gate，preset 继承
全局工具。

**注册到 DSH**：

```js
const unregister = await ctx.agentPresets.register({
  id: 'acme-review.reviewer',
  name: 'reviewer',
  description: '...',
  order: 100,
  plugins: [ /* 行列表 */ ],
})
// 激活失败不会 throw，只会出现在 roster 的 broken 字段里 → 加载器回读并记诊断
```

## 子代理模式（`expose: subagent`，默认）

**加载模式**：**不注册任何用户可见的东西**。`dspack_delegate` 启动子会话时：

1. 生成保留的 `childId` 并记录 `pendingChildren[childId] = definition`；
2. `ctx.subagents.startActivation({ provider: 'spawn', label, childId, request: {
   prompt, parent, maxDepth: 1 }, signal, delivery: 'parent' })`；
3. 子会话继承父组合，`agent/created`（serial，会被 await）触发时按 `childId`
   精确匹配，然后在该子 ctx 上：

```js
agent.ctx.inject(['tools', 'systemPrompt'], (child) => {
  child.systemPrompt.section({ name, order: 1, text: definition.instructions })
  child.tools.restrict({ allow: 过滤后的继承工具名 })
  child.tools.guard((exec) => 委派类工具 ? 'may not delegate' : undefined)
})
```

为什么还要 `guard`：`restrict` **不过滤本层**注册的工具，而本版本会把
`subagent` 这类委派工具装进每个 agent 自己的层。`guard` 是唯一能挡住它的机制。

**结果**：子代理不出现在任何选择器里，模型只能通过 `dspack_delegate` 调用；
子代理不能再委派（默认工具集不含委派类 + `maxDepth: 1` + guard 三重保证）。

## 文件格式

`com.deepseek.dsh/agents/<name>.agent.md`，`name` 必须等于文件名去后缀。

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
| `name` | 是 | kebab-case，且必须等于文件名 |
| `description` | 是 | preset 卡片与委派工具描述 |
| 正文 | 是 | instructions，会话模式作为 persona，子代理模式作为 prompt section |
| `model` | 否 | 映射到 `agentOptions: { provider, model, reasoningEffort }` |
| `tools` | 否 | 抽象词表；省略 = 默认集 |
| `expose` | 否 | `session` / `subagent`，默认 `subagent` |

抽象工具 → 真实工具名：

| 抽象名 | 真实工具（模型可见） |
|---|---|
| `fs` | `read` `write` `edit` |
| `fs_search` | `glob` `grep` |
| `shell` | `pwsh`（Windows）/ `bash` |
| `jobs` | `job_output` `job_list` `job_kill` |
| `schedule` | `schedule_create` `schedule_list` `schedule_delete` `schedule_update` |
| `skill` | `skill` |
| `goal` | `get_goal` `create_goal` `update_goal` |
| `todo` | `todo_write` |
| `ask_user` | `ask_user_question` |
| `web` | `web_search` `web_fetch` |
| `present` | `present` |
| `mcp` | 本包全部 MCP 工具（`mcp__<serverName>__*`） |

## 生命周期

| 动作 | 会话模式 | 子代理模式 |
|---|---|---|
| 加载包 | `agentPresets.register`（立即挂载组合） | 只记录定义 |
| 新会话选择 | 用户可在 picker 里选 | 不可见 |
| 委派 | 传 `agentPreset`，按 preset 组合运行 | 继承父组合 + 注入 |
| `rescan` | 注销旧 preset、重新注册 | 替换定义，下一次委派生效 |
| 卸载 | `unregister()` | 无需撤销 |

## 限制

- preset id 必须唯一：`<packId>.<name>`；包内重名直接报错。
- `model` 目前不预检 route：写错会在子会话第一次请求时由 LLM 层报错。
- 会话模式 preset 只包含上面那组行；要额外能力请写成独立 DSH 插件，dspack 不承载宿主进程内代码。
