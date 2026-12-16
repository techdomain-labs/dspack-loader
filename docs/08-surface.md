# 08 · 工具与命令面（含用法示例）

## 命名边界

| 面 | 命名 | 谁用 | 出现在哪里 |
|---|---|---|---|
| 模型工具 | **下划线** `dspack_*` | 模型 | 工具表 / 工具卡片；**不进入 `/` 菜单** |
| 斜杠命令 | **连字符** `dspack-*` | 人 | `/` 菜单；**不进入工具表** |

两套名字**没有别名互转**：`/dspack_list` 不是命令，`dspack-list` 也不是工具。
这样“人在菜单里看到什么”与“模型能调用什么”边界清晰。命令的连字符形式见
[#斜杠命令](#斜杠命令)，工具的下划线形式见 [#模型工具](#模型工具)。

> 记不住命令时用 `/dspack help`，它在会话里列出全部命令和参数说明。

## 模型工具

这些由模型调用；你可以直接要求模型“用 dspack_list 看下状态”。

### `dspack_list`

> 列出已登记的能力包。

参数：`limit?`（默认 50）。

```text
（你对模型说）列出当前 dspack 包的状态
（模型调用）dspack_list {}
```

返回（渲染后）：

```text
dspack · 1 registered pack

acme-review  [ok]  Acme Review
  path: E:/.../dspack-loader/examples/acme-review
  granted: skills, mcp-http, mcp-stdio, agents, commands, hooks
  loaded: 2 skills · 1 MCP servers · 2 agents · 1 commands · 2 hooks
  diagnostics: none
```

空注册表时会直接给出下一步该用的命令，而不是一个空 JSON。

### `dspack_status`

> 单包详情：指纹、漂移文件、skills、MCP、agents、commands、hooks、manifest、诊断。

参数：`id`（必填，来自 `dspack_list`）。

```text
（你对模型说）看下 acme-review 的详情
（模型调用）dspack_status { "id": "acme-review" }
```

返回里关键几行：

```text
acme-review  [ok]  Acme Review
trust fingerprint: sha256:2aa4…820e
current fingerprint: sha256:2aa4…820e
drifted files:            ← 只有指纹不一致时才出现
  - com.deepseek.dsh/hooks/pre-tool.mjs
skills (2):
  - acme-code-review
  - acme-triage
MCP servers (1):
  - echo [stdio] serverName=acme-review__echo
agents (2):
  - fixer (subagent) tools: fs, fs_search, shell, todo
  - reviewer (session) tools: fs, fs_search, shell, todo, ask_user, skill, mcp
commands (1):
  - /review
hooks (2):
  - tools/pre-execute matcher=^(pwsh|bash)$: node com.deepseek.dsh/hooks/pre-tool.mjs
  - session/created: node com.deepseek.dsh/hooks/session-start.mjs
```

五段能力各自成段，只有加载到内容时才出现；顺序与 `loaded:` 计数一致
（skills → MCP servers → agents → commands → hooks）。hooks 带 matcher 时一并写出。

### `dspack_rescan`

> 改完包里的文件后重载。

参数：`id?`（省略 = 全部）。

```text
（你对模型说）重扫 acme-review
（模型调用）dspack_rescan { "id": "acme-review" }
```

### `dspack_delegate`

> 把任务交给某个 dspack agent 的**新**子会话。

参数：

| 参数 | 含义 | 可选值从哪来 |
|---|---|---|
| `agent` | 完整引用 `<packId>/<name>`，必须与工具说明里的条目完全一致 | **工具描述动态生成的 `Available agents:` 列表**；也可用 `dspack_list` / `dspack_status` 查询包 id 与 agent 名 |
| `prompt` | 完整、自包含的任务描述 | 你写 |

工具的**描述本身就列出当前可委派的 agent**（形如
`- acme-review/fixer (subagent): … [pack Acme Review]`），所以模型不需要先猜或先调
`dspack_list`。列表来自加载器的 `agentIndex`，包含两种 `expose` 的 agent；索引变化时
加载器替换工具定义。没有可委派 agent 时不会注册这个工具；有 agent 但当前会话工具
范围裁掉了 `dspack_delegate` 时，模型也看不到它。

模型在每次请求中看到工具名、描述和参数 schema。`agent` 参数**只接受完整引用**：
自然语言可以说“让 fixer 检查……”，模型再从说明里补全包名；但不接受
`"fixer"` / `"fixer-test"` 这种短名，也不做模糊匹配。完整机制和生效时机见
[04-agents.md](04-agents.md#2-模型是怎么看到的)。

```text
（你对模型说）用 dspack 的 fixer agent 检查一下 README 的拼写
（模型调用）dspack_delegate {
  "agent": "acme-review/fixer",
  "prompt": "Read README.md and list spelling mistakes, one per line. Do not edit files."
}
```

返回：

```json
{ "subagentId": "339e96ee-…", "agent": "acme-review/reviewer", "status": "accepted" }
```

子会话异步运行：这里的 `accepted` 只表示 DSH 已接受启动，不是最终答案；结果稍后
作为消息回到本会话，要用它的结果，就继续与模型对话。模型工具与
`/dspack delegate` 最终调用同一个 `manager.delegate()`，再经
`ctx.subagents.startActivation({ provider: 'spawn', … })` 启动子会话。

**每次调用都新建会话**：同一个 `agent` 再调一次也是新的 `childId`，收不到上一次的
对话。要续同一个会话，用下面两个工具。

### `dspack_list_conversations`

> 列出当前会话下、当前已加载 dspack agent 的可继续子会话。

参数：

| 参数 | 含义 |
|---|---|
| `agent?` | 只列某个 `<packId>/<name>` 的会话 |
| `limit?` | 最多返回多少条；默认 50 |

返回 `{ conversations: [{ subagentId, agent, name?, activity }], total }`。
`activity` 为 `running` | `inactive`；顺序是 DSH subagent catalog 顺序。
只包含可继续（`continuable`）的、`label` 属于当前已加载 dspack agent 的子会话；
diagnostic 行、one-shot、外部会话和其它来源的会话不会出现。

```text
（你对模型说）列出 fixer 的会话
（模型调用）dspack_list_conversations { "agent": "acme-review/fixer" }

（渲染）dspack · 1 subagent conversation(s)
        339e96ee-…  acme-review/fixer  [inactive]  name: agent-1
```

### `dspack_send_message`

> 给已有 dspack 子会话再发一条消息，继续同一个会话。

参数：

| 参数 | 含义 |
|---|---|
| `agent` | `<packId>/<name>`；必须与该会话的 `label` 一致 |
| `subagentId` | 上次 `dspack_delegate` 或 `dspack_list_conversations` 返回的 id |
| `message` | 完整、自包含的后续消息 |

目标必须在当前调用方的 subagent catalog 里、可继续、且属于这个 agent；不满足就
报错，不会发出去。运行中的子会话在下一步收到消息；空闲或已结束的会开启新一轮，
必要时由 DSH 冷恢复其持久化 Session。结果要到稍后的完成通知里才有。

```text
（你对模型说）继续刚才那个 fixer 会话，再检查一遍 src/app.ts
（模型调用）dspack_send_message {
  "agent": "acme-review/fixer",
  "subagentId": "339e96ee-…",
  "message": "Re-check src/app.ts and report only new findings."
}
```

返回：

```json
{ "subagentId": "339e96ee-…", "agent": "acme-review/fixer", "status": "accepted", "messageId": "msg-…" }
```

这两个工具只在存在可委派 agent 时注册；没有新的斜杠命令，`/dspack delegate` 仍只
新建会话。

## 斜杠命令

| 命令 | 参数 | 作用 |
|---|---|---|
| `/dspack` | — | 列出已登记包（等同 `/dspack list`） |
| `/dspack list` | — | 同上 |
| `/dspack status` | `<packId>` | 单包详情 |
| `/dspack rescan` | `[packId]` | 重扫一个或全部 |
| `/dspack enable` | `<packId>` | 重新加载被禁用的包 |
| `/dspack disable` | `<packId>` | 卸载能力但保留记录与授权 |
| `/dspack add` | `<绝对路径>` | 检查 → 信任弹窗 → 登记 → 加载 |
| `/dspack remove` | `<packId>` | 确认 → 卸载 → 删记录 |
| `/dspack delegate` | `<packId>/<name> <prompt>` | 以该 agent 开子会话 |
| `/dspack help` | — | 命令总表 |
| `/dspack-list` | — | `/dspack list` 的短形式 |
| `/dspack-status` | `<packId>` | `/dspack status` 的短形式 |
| `/dspack-rescan` | `[packId]` | `/dspack rescan` 的短形式 |
| `/dspack-enable` | `<packId>` | `/dspack enable` 的短形式 |
| `/dspack-disable` | `<packId>` | `/dspack disable` 的短形式 |
| `/dspack-add` | `<绝对路径>` | `/dspack add` 的短形式 |
| `/dspack-remove` | `<packId>` | `/dspack remove` 的短形式 |
| `/dspack-delegate` | `<packId>/<name> <prompt>` | `/dspack delegate` 的短形式 |

### `rescan` / `disable` / `enable` / `remove` 怎么选

| 你想 | 用 | 记录还在吗 | 授权/指纹还在吗 |
|---|---|---|---|
| 让磁盘上的改动生效 | `/dspack rescan` | 在 | 在（指纹变了会变 `needs-review`） |
| 暂时不加载它 | `/dspack disable` | 在 | 在 |
| 重新加载 | `/dspack enable` | 在 | 在 |
| 彻底不要了 | `/dspack remove` | 删除 | 删除 |

### 逐条示例

```text
/dspack help
    → 命令总表 + 参数说明 + 去哪里找 packId / name

/dspack
/dspack list
/dspack-list
    → dspack · 1 registered pack
      acme-review  [ok]  E:/.../dspack-loader/examples/acme-review
        granted: skills, mcp-http, mcp-stdio, agents, commands, hooks
        loaded: 2 skills, 1 MCP servers, 2 agents, 1 commands, 2 hooks

/dspack status acme-review
/dspack-status acme-review
    → 指纹、漂移文件、skills / MCP / agents / commands / hooks 列表、诊断

/dspack rescan
/dspack rescan acme-review
/dspack-rescan acme-review
    → dspack · re-scanned
      acme-review: ok

/dspack disable acme-review
/dspack-disable acme-review
    → disabled acme-review — every capability is unloaded; the record and its trust grants are kept.

/dspack enable acme-review
/dspack-enable acme-review
    → enabled acme-review  [ok]
      loaded: 2 skills, 1 MCP servers, 2 agents, 1 commands, 2 hooks

/dspack add E:\work\dspack-loader\examples\acme-review
    → 弹出多选信任框：skills / agents / mcp-http / mcp-stdio / commands / hooks
      全不选 = 默认 skills, agents, mcp-http
    → 授权后返回 registered / re-authorized + 已加载计数

/dspack add <同一个已登记路径>
    → 弹窗多一段 “Changes since the previous registration:”
       指纹旧值 → 新值、新增/移除的 skills / MCP / agents / commands / hooks
       无变化时明确写 “no changes”
      全不选 = 保留原有授权
    → 结果里可能多一行 “grants changed: +commands”

/dspack remove acme-review
    → 弹出 Remove / Keep 二选一；Remove 后 unload + 删记录

/dspack delegate acme-review/fixer 检查 README 拼写，只列出不修改
/dspack-delegate acme-review/fixer 检查 README 拼写，只列出不修改
    → dspack · delegation accepted by acme-review/fixer
      child session: …（结果稍后作为消息回到本会话）
```

### 怎么知道 `<packId>` 和 `<name>` 填什么

```text
/dspack list                 → acme-review          ← 这是 <packId>
/dspack status acme-review   → agents:
                                 - fixer (subagent)    ← 这是 <name>，完整写法 acme-review/fixer
                                 - reviewer (session)  ← acme-review/reviewer
```

包内 agent 的**暴露级别**也会列出来。注意 `expose` 只影响“人类能否直接选为会话
模式”，**两种 agent 都能被委派**：`reviewer`（session）既能被用户选为会话模式，
也能作为子代理被 `dspack_delegate` 调用；`fixer`（subagent）只能被委派。
详见 [04-agents.md](04-agents.md)。

## 哪些是“自动的”，哪些必须显式调用

| 你想做的事 | 自然语言（模型翻译成工具调用） | 显式命令（你亲手敲） |
|---|---|---|
| 查状态 | ✅ 说“看看 dspack 装了什么” → 模型调 `dspack_list` | `/dspack list` |
| 单包详情 | ✅ 说“看下 acme-review 详情” → `dspack_status` | `/dspack status acme-review` |
| 重扫 | ✅ 说“重扫 acme-review” → `dspack_rescan` | `/dspack rescan acme-review` |
| 用某个 agent | ✅ 说“让 fixer 去检查 README” → `dspack_delegate` | `/dspack delegate acme-review/fixer 检查 README` |
| 在同一个子会话里继续 | ✅ 说“继续刚才那个 fixer 会话” → `dspack_send_message`（先 `dspack_list_conversations` 找 id） | 无斜杠命令；由模型调用 |
| 登记 / 授权 / 删除 | ❌ **模型没有这些工具** | 只能 `/dspack add`、`/dspack remove` |

**为什么“说一句就行”**：有可委派 agent、且当前会话的工具范围能看到它时，
`dspack_delegate` 会在模型的工具表里，而且它的**描述本身动态列出当前可委派的
agent**（形如 `- acme-review/fixer (subagent): …`）。所以你说“让 fixer 去做 X”时，
模型能从描述里找到完整引用并调用工具，不需要你写 `/dspack-delegate`。工具参数仍须
传 `<packId>/<name>`；模型根据说明补全短名和工具拒绝短名是两回事。

但“自动”指的是**工具由模型决定何时调用**，不是 Harness 会自己委派。两种写法的
差别：

| 写法 | 谁做决定 | 适用 |
|---|---|---|
| 自然语言「让 fixer 检查 README」 | 模型判断并调用 `dspack_delegate` | 日常对话；措辞自然 |
| `/dspack delegate acme-review/fixer 检查 README` | 你直接发起，父会话不需要模型回合 | 想确定性地启动、不想让模型代劳 |

两个都是“显式启动子会话”；不同之处只是**触发者**。最稳的措辞是带上完整
`<packId>/<name>`（例如“用 acme-review/fixer 做 X”），这样不依赖模型猜包名。

## 典型工作流（照抄即可）

```text
1) 登记一个包
   /dspack add E:\work\dspack-loader\examples\acme-review

2) 确认状态
   /dspack status acme-review          → [ok]，diagnostics: none

3) 用它的技能
   （对模型说）用 acme-triage 技能帮我判断这个测试失败的原因
   （模型会在 catalog 里看到 acme-triage 并调用 skill 工具）

4) 用它的 MCP 工具
   （对模型说）调用 acme-review 的 echo 工具，内容是 hello
   （模型调用 mcp__acme-review__echo__echo { "text": "hello" }）

5) 用它的 agent
   （对模型说）让 acme-review/fixer 去修 README 的拼写
   或  /dspack delegate acme-review/fixer 修 README 的拼写

6) 用它的人类命令
   /review src/app.ts
   （模板渲染后作为新一轮用户消息交给模型）

7) 验证 hook
   （对模型说）执行 pwsh 命令：echo "rm -rf /tmp/demo"
   → 被 hook 拒绝：destructive command blocked by acme-review

8) 改包之后
   改 skills/**            → 什么都不用做
   改执行面文件            → /dspack rescan acme-review
   指纹变了               → /dspack add <同一路径>，看差异并重新授权
   想临时停用             → /dspack disable acme-review
   再启用                 → /dspack enable acme-review

9) 收尾
   /dspack remove acme-review
```

## 输出可见性（为什么有时“执行了却看不到”）

### 弹窗：结果浮在输入框上方

`/dspack…` 命令一跑完，结果就以**弹窗**形式浮在输入框卡片上方——和 `/` 命令菜单
同一个位置（`conversation.input.overlay`），不用去转录末尾找、也不用展开：

```text
┌─ dspack · /dspack list ────────────────── 完成  × ─┐
│ acme-review  [ok]  Acme Review                     │
│   path: E:/.../examples/acme-review                │
│   granted: skills, agents, mcp-http                │
└────────────────────────────────────────────────────┘
   ↑ 浮在输入框卡片上沿，不是会话历史的一条
```

- 数据来自 DSH 的客户端事件 `command/executed`（`ctx.on`）：命令仍在宿主执行，
  只有**敲这条命令的那个标签页**弹窗，别的标签页不重复弹；**宿主侧零改动**。
- 关闭：`Esc`、点弹窗外面、右上角 `×`；下一条 `/dspack…` 命令直接替换上一条。
- 首行 `dspack · /<命令>` 是标题，其余是正文（等宽、可滚动，最高约 320px）；
  失败时边框与状态胶囊转错误色。
- 覆盖 `/dspack` 与八个短形式，以及 `/dspack help`；包自己的命令（例如 `/review`）
  不走这个弹窗。
- 转录里仍留一行命令记录（`command/run` + `command/done`）：弹窗是“立刻看见”，
  转录是“之后还能查到”。弹窗不写会话日志、不写磁盘，刷新页面即消失。

### 转录为什么有时看不到

命令执行一定写会话日志（`command/run` + `command/done.text`），但**新建会话在产生
第一个回合前显示的是欢迎页**，会话区被盖住，所以首条消息就是命令时会“执行了但
看不到”。这不是 dspack 特有行为（`/permission`、`/goal` 在空白会话里同样）。
弹窗不受这个限制：它挂在 composer 上，欢迎页里也能弹。

要立刻看到信息：

1. 让**模型**调 `dspack_list` / `dspack_status` —— 工具卡片即时渲染，不依赖转录区状态；
2. 或者先发一句普通消息，再敲命令；
3. 任何时候都能从会话日志确认 `command/done.text`。

命令输出的首行固定是 `dspack · /命令名`，多行细节在后（可展开），空注册表时直接
给出下一步命令。

## Web GUI 面板（左侧栏 dspack-loader 入口）

Web GUI 的左侧栏多一个 **dspack-loader** 入口，和「自动化任务」「SSH」
「上下文洞察」同层。点开是一屏，把所有已登记包列出来，并可直接执行 **登记 /
删除 / 详情 / 重扫 / 启用 / 禁用**；每次调用的结果留在面板下方「调用记录」里，
一条一张小卡片。

| 面板里的内容 | 来源 |
|---|---|
| 包名、packId、加载状态 | 与 `dspack_list` 同一份摘要 |
| 路径 | 登记记录里的 `path` |
| 授权胶囊 | 六项能力里**真正被授予**的那些（未授权的不显示） |
| 已加载计数 | skills / MCP / agents / commands / hooks（为 0 的省略） |
| 诊断 | 每条 `severity: code: message`，有问题才出现 |
| 登记表路径 | `$DSH_HOME/dspack/registry.json`，面板底部 |

面板里的按钮与命令一一对应，结果文案同源（复用同一批 renderer）：

| 按钮 | 等价命令 | 说明 |
|---|---|---|
| 详情 | `/dspack status <id>` | 只读 |
| 重扫 / 全部重扫 | `/dspack rescan [id]` | 重新解析并按指纹对账 |
| 禁用 / 启用 | `/dspack disable` / `enable <id>` | 只动加载状态，保留授权 |
| 登记包 | `/dspack add <path>` | 两步弹窗：先检查、再勾选能力、再登记 |
| 删除 | `/dspack remove <id>` | 确认弹窗，同意后卸载并删记录 |

- **模型侧仍然没有任何登记或授权入口**：登记与删除只能由人点出来（面板弹窗或
  `/dspack add` / `/dspack remove`）。
- 数据与动作走宿主侧两个精确路由：`GET /dspack/packs`、`POST /dspack/action`
  （`lib/web.js`），只在有 Web 服务器的组合里注册；headless / CLI 组合照旧只有
  模型工具和斜杠命令。
- 浏览器半边是 `lib/client.js`：一个 `sidebar.panellist` 行 + 一个 `main` 面板。

改 `lib/client.js` 走 HMR 热更新，刷新页面即可；改宿主侧（`lib/web.js`、
`lib/loader.js`）要重启 DSH，或者在「设置 → 插件」里把 `dspack-loader`
关掉再打开一次。

面板结构、登记/删除弹窗、调用记录、协议、安全模型与排错见
[12-panel.md](12-panel.md)。

不要这个面板时：删掉 `package.json` 里的 `dsh.client` 与 `exports['./client']`，
再删 `lib/web.js`、`lib/client.js` 与 `tests/client.test.mjs`、
`tests/web.test.mjs`，重启后只剩模型工具与命令面。

## 什么时候用哪个面

| 目的 | 用 |
|---|---|
| 让模型自查“现在挂载了什么” | 模型工具（对模型说一句即可） |
| 人要看状态 | 左侧栏 **dspack 面板**（一屏看全），或 `/dspack list` / `/dspack status` |
| 登记、复核、删除 | 只有斜杠命令（需要人类确认） |
| 让某个 dspack agent 干一件新活 | 模型 `dspack_delegate`，或 `/dspack delegate` |
| 继续某个已有 dspack 子会话 | 模型 `dspack_list_conversations` → `dspack_send_message` |
