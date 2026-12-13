# 12 · Web GUI 侧边栏面板

左侧栏的 **dspack-loader** 入口：一屏看全所有已登记包，并且可以直接在里面
**登记 / 删除 / 详情 / 重扫 / 启用 / 禁用**，每次调用的结果留在面板底部。
它是斜杠命令和模型工具之外的第三个面，面向“我只想看一眼、顺手动一下”的场景。

- 面的分工见 [08-surface.md](08-surface.md)；
- 它读写的状态仍是 [07-trust-and-registry.md](07-trust-and-registry.md) 里的登记表；
- **模型仍然没有任何登记或授权入口**：登记与删除只能由人点出来。

## 目录

- [打开方式](#打开方式)
- [面板结构](#面板结构)
- [包卡片](#包卡片)
- [登记包（弹窗）](#登记包弹窗)
- [删除包（弹窗）](#删除包弹窗)
- [调用记录](#调用记录)
- [全部动作对照](#全部动作对照)
- [数据协议](#数据协议)
- [安全模型](#安全模型)
- [生效方式](#生效方式)
- [排错](#排错)
- [加一个操作要改哪几处](#加一个操作要改哪几处)

## 打开方式

Web GUI 左侧栏，与「自动化任务」「SSH」「上下文洞察」同一层，标签是
**dspack-loader**，图标是一个包裹盒。点它，右侧主区切换成面板。

它由两处注册组成（浏览器半边 `lib/client.js`）：

| 槽位 | 注册 | 作用 |
|---|---|---|
| `sidebar.panellist` | `id: 'dspack'` + 图标 | 左侧栏那一行，标签取 `panel.label`（即 `dspack-loader`） |
| `main` | `key: 'dspack'` | 点开后的面板本体 |

`order: 30`，排在「自动化任务」（10）之后。

## 面板结构

```text
dspack 能力包   1                        [登记包] [全部重扫] [刷新]
──────────────────────────────────────────────────────────────────
Acme Review  acme-review  [ok]
  E:/.../dspack-loader/examples/acme-review
  (skills) (agents) (mcp-http) (mcp-stdio) (commands) (hooks)
  2 skills   1 MCP   2 agents   1 commands   2 hooks
  [详情] [重扫] [禁用] [删除]
──────────────────────────────────────────────────────────────────
调用记录
  ┌──────────────────────────────────────────────────────────┐
  │ ● 重扫  acme-review                              21:20:05 │   ← 成功
  │──────────────────────────────────────────────────────────│
  │ dspack · re-scanned                                      │
  │ acme-review  [ok]  2 skills · 1 MCP servers · …          │
  └──────────────────────────────────────────────────────────┘
  ┌──────────────────────────────────────────────────────────┐
  │ ● 删除  ghost                                    21:21:00 │   ← 失败（红）
  │──────────────────────────────────────────────────────────│
  │ no dspack pack with id "ghost"                           │
  └──────────────────────────────────────────────────────────┘
面板与 /dspack 命令对同一份登记表操作；模型没有任何登记或授权入口。
登记表: C:\Users\…\.dsh\dspack\registry.json
```

## 包卡片

| 位置 | 内容 | 来源 |
|---|---|---|
| 标题行 | 包名 · packId · 状态胶囊 | 摘要里的 `name` / `id` / `status` |
| 路径 | 登记记录里的绝对路径 | `path` |
| 授权胶囊 | **只列真正授予的能力**；一个都没授予时显示“未授权任何能力” | `capabilities` |
| 计数 | skills / MCP / agents / commands / hooks，为 0 的省略 | `counts` |
| 诊断 | 有问题才出现，每行 `severity: code: message` | `diagnostics` |
| 按钮 | `详情` `重扫` `禁用`（未启用时是 `启用`）`删除` | — |

状态胶囊配色：`ok` 绿、`partial` / `needs-review` 黄、`disabled` 灰、其余红。

## 登记包（弹窗）

标题栏的 **登记包** 打开一个两步弹窗——先看清楚，再决定给什么权限：

```text
┌─ 登记 dspack 包 ─────────────────────────────────────┐
│ 包目录（绝对路径）                                    │
│ [E:\packs\my-pack                              ]      │
│                                    [检查]             │
│ ┌───────────────────────────────────────────────────┐ │
│ │ Pack: My Pack (my-pack)                           │ │
│ │ Path: E:/packs/my-pack                            │ │
│ │ Fingerprint: sha256:…                             │ │
│ │ Skills (2): one, two                              │ │
│ │ MCP servers (1):                                   │ │
│ │   - echo [stdio] node tools/echo.mjs              │ │
│ └───────────────────────────────────────────────────┘ │
│ 授予哪些能力                                          │
│  ☑ skills        ☑ agents       ☐ mcp-http            │
│  ☐ mcp-stdio     ☐ commands     ☐ hooks               │
│                              [取消]   [登记]          │
└───────────────────────────────────────────────────────┘
```

1. 填目录 → **检查**：宿主侧 `inspect` 解析这个目录，**不登记**任何东西，返回
   与 `/dspack add` 信任弹窗同一份预览文本（`previewText`）；
2. 勾能力 → **登记**：宿主侧 `add` 用勾选结果登记。默认勾选 = 已有授权（重新登记
   时）或安全默认集（`skills` / `agents` / `mcp-http`）；
3. 登记成功关窗，列表刷新，结果同时进「调用记录」。

细节：

- 目录已登记时，弹窗多一行提示，并把检查结果里的 **diff**（与上次注册比）也显示出来；
  空勾选不会静默收回权限——回落到原有授权，规则与 `/dspack add` 一致。
- packId 被另一个已登记包占用时，检查结果里会标红提示占用者路径。
- 面板登记的记录写 `grantedBy: "web-panel"`，`dspack_status` 里能看出这次授权
  来自面板而不是 `/dspack add`。

## 删除包（弹窗）

卡片上的 **删除** 打开确认框，写明后果，再执行：

```text
┌─ 删除包 · acme-review ───────────────────────────────┐
│ 会卸载它的全部能力（skills / MCP / agents / commands   │
│ / hooks），并删除登记记录与授权。磁盘上的包目录不会被   │
│ 删除。                                                │
│ E:/…/examples/acme-review                             │
│                              [取消]   [删除]          │
└───────────────────────────────────────────────────────┘
```

确认后宿主侧 `remove` 卸载全部能力、删掉记录、重写登记表。**磁盘目录不动**，
需要时再登记一次即可。

## 调用记录

面板底部按时间**倒序**保留最近 20 条，**每条都是一张独立的小卡片**，不再是一段
连续文本：

| 元素 | 含义 |
|---|---|
| 状态圆点 | 绿 = 成功，红 = 失败 |
| 动作胶囊 | 详情 / 重扫 / 启用 / 禁用 / 检查 / 登记 / 删除 |
| 目标 | 包 id，或登记时的路径 |
| 时间 | 本地 `时:分:秒`，右对齐 |
| 分隔线 + 正文 | 宿主返回的原文，等宽字体；详情卡片按内容展开，其余动作超过 180px 在条目内滚动 |

- 失败条目整张卡片转错误色（左边框、头部底色、圆点）。
- **详情卡片不截断**：`详情` 的正文按内容展开（页面滚动），因为这一动作的意义
  就是一次看全；其余动作保留 180px 内部滚动，避免长结果把记录列表撑散。
- 详情正文按 `loaded:` 的顺序分段列出 **skills / MCP servers / agents / commands /
  hooks**，再跟 manifest 与诊断；没有加载到内容的段不出现，所以能力包加载了什么
  都能在同一个卡片里核对。
- 文案与 `/dspack` 命令、`dspack_status` 工具**完全同源**（复用
  `renderStatus` / `renderRescan` / `setEnabled().text` / `registrationText`）。
- 记录只活在页面里：切走面板再回来会重建组件，记录清空；不写会话日志、不写磁盘。

## 全部动作对照

| 面板动作 | 等价命令 | 改什么 | 需要弹窗 |
|---|---|---|---|
| 详情 | `/dspack status <id>` | 无（只读） | — |
| 重扫 / 全部重扫 | `/dspack rescan [id]` | 重新解析并按指纹对账 | — |
| 禁用 | `/dspack disable <id>` | 卸载能力，记录与授权保留 | — |
| 启用 | `/dspack enable <id>` | 重新加载 | — |
| 检查 | `/dspack add` 的第一步 | 无（只读解析） | 登记包弹窗 |
| 登记 | `/dspack add <path>` | 写登记表、授权、加载能力 | 登记包弹窗 |
| 删除 | `/dspack remove <id>` | 卸载能力并删记录 | 删除包弹窗 |

「委派 agent」不在这里：它需要一个父会话与任务描述，产出是子会话——用
`dspack_delegate` 或 `/dspack delegate`。

## 数据协议

宿主半边 `lib/web.js` 注册两个**精确**路由，只在有 Web 服务器的组合里注册
（`ctx.inject(['webServer'], …)`，headless / CLI 组合不受影响也不提供面板）。

### `GET /dspack/packs`

面板加载与「刷新」用。只接受 `GET` / `HEAD`，其它方法 `405`，`cache-control: no-store`：

```json
{
  "total": 1,
  "registryPath": "C:\\Users\\…\\.dsh\\dspack\\registry.json",
  "packs": [
    {
      "id": "acme-review",
      "name": "Acme Review",
      "path": "E:/…/examples/acme-review",
      "enabled": true,
      "status": "ok",
      "icon": { "path": "…", "declared": "…", "exists": true },
      "capabilities": { "skills": true, "agents": true, "mcp-http": true, "mcp-stdio": true, "commands": true, "hooks": true },
      "counts": { "skills": 2, "mcpServers": 1, "agents": 2, "commands": 1, "hooks": 2 },
      "diagnostics": []
    }
  ]
}
```

`packs[]` 与 `dspack_list` 的返回值是同一份摘要（`manager.listPacks()`）。

### `POST /dspack/action`

一次一个动作，请求体 `{ action, ... }`：

| 动作 | 必填 | 作用 |
|---|---|---|
| `status` | `packId` | `renderStatus(packStatus(id))` |
| `rescan` | —（`packId` 可选） | `rescanPacks(id)`，省略即全部 |
| `enable` / `disable` | `packId` | `setEnabled(id, …)` |
| `inspect` | `path` | `inspectPack(path)`：只解析，返回 `preview` / `diff` / `defaults` / `idConflict` |
| `add` | `path`，`capabilities` 可选 | `registerPack(path, capabilities)` |
| `remove` | `packId` | `forgetPack(id)` |

| 状态码 | 何时 |
|---|---|
| `200` | 动作执行完毕；**业务失败也在 200 里**，用 `ok: false` 表达 |
| `400` | 动作名不在白名单、缺 `packId` / `path`、请求体不是 JSON 或超过 4 KiB |
| `405` | 方法不是 `POST` |
| `415` | 缺 `content-type: application/json` 或 `x-dspack-panel: 1` |
| `500` | 未预期的内部错误 |

成功响应带上动作结果与**最新列表**，面板不需要再发一次 `GET`：

```json
{
  "ok": true,
  "action": "inspect",
  "path": "E:/packs/my-pack",
  "text": "Pack: My Pack (my-pack)\n…",
  "inspection": {
    "id": "my-pack", "name": "My Pack", "path": "E:/packs/my-pack",
    "fingerprint": "sha256:…", "preview": "…", "diff": "…",
    "registered": false, "defaults": ["skills", "agents", "mcp-http"], "idConflict": null
  },
  "total": 1,
  "registryPath": "…",
  "packs": [ … ]
}
```

`inspect` 不写任何状态；`add` / `remove` / `enable` / `disable` 会重写登记表。

## 安全模型

| 约束 | 为什么 |
|---|---|
| 只监听 Web GUI 已绑定的监听器 | 面板与 GUI 同源，不额外开端口 |
| 动作路由要求 `content-type: application/json` **且** `x-dspack-panel: 1` | 自定义头 + 非简单内容类型都会触发预检，而本服务不回答预检，因此跨站页面无法发起该请求 |
| 只有七个动作，参数只认 `packId` / `path` / 能力名 | 没有任意命令执行、没有任意文件读写、没有路径穿越（`inspect` 会 `realpath` 并把包根约束在解析结果内） |
| 登记是一次**人在弹窗里的勾选**，不是模型决定 | 模型侧仍然只有 `dspack_list/status/rescan/delegate`，没有任何登记或授权工具 |
| 面板授权记 `grantedBy: "web-panel"` | 事后能区分授权的来源 |
| 鉴权沿用 DSH Web 服务器 | 0.3.0 起 `webServer.register` 的路由默认要求认证（`auth: 'required'`）：面板与 GUI 同源，浏览器带着登录 cookie 才取得到；无 cookie 的请求得到 401。没有认证提供者的组合（headless）里这条路由不会被注册到可用的监听器上 |
| 不做额外的应用层鉴权 | 面板信任“已通过 GUI 登录的浏览器”。绑定非回环地址时，同网段能否打开面板取决于 GUI 自己的登录；需要更强隔离请只绑 `127.0.0.1`（默认） |

一个本地进程本来就能直接改 `registry.json`，所以“本机能 POST 这个路由”并不比
“本机能写那个文件”多出权限；跨站页面才是这里的真实威胁，上面第一条约束就是为它设的。
0.3.0 把“本机进程也要先登录”变成了默认值，本插件沿用该默认，不额外放开。

## 生效方式

| 改了哪里 | 怎么生效 |
|---|---|
| `lib/client.js`（浏览器半边） | 保存后宿主推送新 rev，**刷新页面**即可（HMR） |
| `lib/web.js`、`lib/loader.js`、`index.js`（宿主半边） | **重启 DSH**，或在「设置 → 插件」里把 `dspack-loader` 关掉再打开 |

`package.json` 里的 `exports['./client']` 与 `dsh.client.platform === 'web'` 是浏览器
半边被加载的前提；`dsh.client` 在宿主启动时读取并缓存，只改它就必须重启。

## 排错

| 现象 | 原因 | 处理 |
|---|---|---|
| 左侧栏没有 dspack-loader | `lib/client.js` 没被加载：缺 `dsh.client`、bundle 语法错、或页面未刷新 | 看「设置 → 插件」里本行的页面级同步失败提示；刷新页面；确认 `package.json` |
| 面板显示“读不到 dspack 状态 — 404” | 宿主半边还没重新执行，`/dspack/packs` 未注册 | 重启 DSH 或开关一次插件行 |
| 点「登记包」→「检查」报 `path does not exist` | 路径写错，或用了相对路径但当前工作目录不是它以为的目录 | 填绝对路径 |
| 检查成功但「登记」报 `invalid` | 包目录结构不合规（`plugin.json` 缺字段等） | 按 [../docs/07](07-trust-and-registry.md) 与 `dspack/SPEC.md` 修 |
| 记录里红条 `no dspack pack with id "x"` | 包已被别处删除（命令行 / 会话） | 点「刷新」重新读 |
| 面板数据停在旧状态 | 面板不轮询 | 点「刷新」或执行任一带返回的动作 |

## 加一个操作要改哪几处

三处，缺一不可：

1. **`lib/web.js`**：把动作名加进 `ACTIONS`（若用 `path` 而不是 `packId`，再加进
   `PATH_ACTIONS`），在 `serveAction` 的分支里调用 manager 对应方法，返回
   `{ ok, text, …panelPayload(manager) }`；
2. **`lib/client.js`**：在 `PackCard` 或标题栏加一个按钮，走同一个
   `run(action, payload, target)`；文案加进 `zh` / `en` 字典（`action.*` 与 `panel.*`）；
3. **测试**：`tests/web.test.mjs` 补 200 / 400 两个分支，`tests/client.test.mjs`
   补卡片按钮与文案。

不需要动 `package.json`：浏览器半边与宿主半边是同一个包的两个人格。
