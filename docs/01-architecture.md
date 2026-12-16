# 01 · 加载器在 DSH 里的位置

## 1. 它是什么，不是什么

| | |
|---|---|
| **是** | 一个普通 DSH Host Bundle：`package.json` 声明 `dsh.bundle.patch`，patch 插入一行 `@techdomain-ai/dspack-loader` |
| **是** | 一个 Host 插件：`export function apply(ctx, config)` + `export const inject = [...]` |
| **不是** | 不是 dspack 的解释器进程；它跑在 Host 进程里，用 `ctx` 服务完成注册 |
| **不是** | 不把 dspack 装进 profile（不 `pnpm add` 包本身、不改 `dsh.profile.bundles`） |
| **不是** | 不解析 Codex/Claude/Copilot 的专属目录 |

它自己的持久状态只有一个文件：`$DSH_HOME/dspack/registry.json`。这个文件
**不属于** DSH 的 profile 组合，删掉它不会影响 Harness 启动，只会让加载器认为
没有包。

## 2. DSH 的启动与插件加载（与本插件相关的部分）

```text
dsh web / Desktop
  ├─ 读 $DSH_HOME/profiles/<name>/package.json 的 dsh.profile.bundles（有序）
  ├─ 逐个 bundle 叠加 dsh.bundle.patch → 得到 Loader 条目树（每行 = 一个插件）
  ├─ 叠加 profile 的 cordis.patch.yml、$DSH_HOME/cordis.patch.yml、--patch
  ├─ Loader 逐行 import(name) 并调用 apply(ctx, rowConfig)
  └─ 每个插件的注册（tools/skills/commands/events…）都由该行的 fiber 持有
```

要点：

- **注册即 effect**。`ctx.tools.register()`、`ctx.skills.registerProvider()`、
  `ctx.commands.register()`、`ctx.on()`、`ctx.plugin()` 返回的都是 disposer，并挂在
  调用方 fiber 上；该行被禁用、配置重载、插件卸载时自动撤销。
- **模型侧每个 step 重新组装**：`ctx.systemPrompt.assemble()` 重新收集 prompt
  section 与工具表，`ctx.skills.snapshot()` 由 `dsh-tool-skill` 在
  `agent/pre-step` 里做。因此“注册完成后下一步就生效”，不需要重启。
- **Host 代码不受会话沙箱限制**：加载器能读任意路径、起子进程。安装它本身要走
  DSH 的插件安装审批，这也是为什么 dspack 的“信任”只是“挂不挂”，不是隔离。

## 3. 加载器的生命周期

```text
apply(ctx, config)
  ├─ 读 registry.json（损坏则备份 .corrupt-<ts> 并从空表启动）
  ├─ 启动对账：逐包 stat → parse → 指纹比对 → 加载 / 标 needs-review
  ├─ 注册模型工具 dspack_list / status / rescan / delegate
  ├─ 注册斜杠命令 /dspack*（连字符，仅人类可见）
  ├─ 注册 agent/created、agent/disposed 监听（子代理模式注入）
  └─ 按需为 hooks 事件挂监听

rescan(packId?)
  ├─ 逆序撤销该包已注册资源（preset → commands → MCP fiber → skill provider）
  ├─ 重新 parse + 指纹比对
  └─ 重新加载；指纹不符 → needs-review（执行类能力不加载）

remove(packId)
  ├─ 撤销全部资源
  ├─ 删除记录并原子写回
  └─ 重建委派工具描述与 hook 监听集合

disable(packId)
  ├─ 撤销全部资源（同 remove）
  ├─ 保留记录、授权与指纹，只把 enabled 置为 false
  └─ 状态 disabled；enable 时按同一记录重新对账

unload(插件行禁用)
  └─ 所有包的资源 + 工具 + 命令 + 监听全部撤销
```

**没有常驻文件监听。** 运行期改文件不会自动生效：用 `/dspack rescan` 或
`dspack_rescan`。启动对账是唯一一次自动扫描，用来接住 DSH 停机期间的改动。

## 4. 注册点总表

| 能力 | DSH API | 归属作用域 | 生效时机 | 撤销 |
|---|---|---|---|---|
| skills | `ctx.skills.registerProvider(create)` | 全局层（无 scope） | 下一次 `agent/pre-step` | 返回的 disposer |
| MCP | `ctx.plugin(McpClient, config)` | 全局层 | 下一次模型请求（工具表重算） | `fiber.dispose()` |
| agents（session） | `ctx.agentPresets.register(definition)` | 预设注册表 | 新会话 / 委派时可选 | 返回的 unregister |
| agents（subagent） | `agent/created` → `agent.ctx.inject(['tools','systemPrompt'])` | 该子会话 scope | 子会话新建或冷恢复后第一次请求前 | 子 ctx 销毁 |
| 工具裁剪（preset） | `ctx.tools.restrict({deny})`（`gate.js` 行） | 该 preset scope | 立即（视图重算） | disposer |
| commands | `ctx.commands.register(definition)` | 全局层 | 立即（用户下一次 `/`） | disposer |
| hooks | `ctx.on(event, handler)` + `ctx.subprocess.spawn` | 插件 fiber | 立即 | disposer |
| 委派 | `ctx.subagents.startActivation(spec)` | 调用时 | 子会话生命周期 | 子会话 |
| 续聊 | `ctx.subagents.sendMessage(parent, childId, content, { signal })` | 调用时 | 立即（运行中下一步 / 空闲或结束则冷恢复） | 不新增资源 |
| 会话发现 | `ctx.subagents.listDescendants(parent.id, signal)` | 调用时 | 只读，不恢复 Agent | — |
| 检查工具 | `ctx.tools.register(toolDefinition)` | 全局层 | 下一次请求 | disposer |
| Web GUI 面板 | `ctx.inject(['webServer'], …)` → `webServer.register({kind:'exact', path})` | 宿主 HTTP 监听器 | 立即 | 返回的 disposer（随 effect） |
| 面板的浏览器半边 | `dsh.client` + `exports['./client']` → `sidebar.panellist` / `main` 槽位 | 浏览器模块系统 | 页面加载 | 槽位 disposer |

> 面板那两行是**可选**的：没有 `webServer` 的组合（headless / CLI）只是不提供
> 面板，加载器的模型工具与命令面照常工作；细节见
> [12-panel.md](12-panel.md)。

> 为什么 MCP 用 `ctx.plugin` 而不是 `ctx.loader.create`：后者会在 Loader 根树里
> 留下一个**没有 patch 行**的条目，HMR/插件管理器会把它判成 “unmanaged-plugin”，
> 于是禁用插件必须重启。`ctx.plugin` 创建的是本插件自己的子 fiber，随插件一起
> 关闭。

## 5. 为什么 preset 里会有“第二份”加载器

`expose: session` 的 agent 用 Agent Preset 表达，而 preset 的“工具集合”由它自己
的行决定；要让 `tools: [fs, todo]` 真正生效，还必须挡住该 preset 从全局层继承
到的工具（本加载器的 `dspack_*`、别的包的 MCP 工具等）。

做法：preset 组合的最后追加一行

```yaml
- id: dspack-gate
  name: '@techdomain-ai/dspack-loader/gate'
  config: { gate: { allow: [read, write, edit, ...] } }
```

`gate.js` 只做一件事：在 preset scope 上 `ctx.tools.restrict({deny})`，并在
`tools/change` 时重算 deny 集合。它被拆成**独立模块**的原因见
[09-troubleshooting.md](09-troubleshooting.md#restart-required)：preset 树里的模块
无法被 HMR 重载，把 gate 与主代码分开，改主代码就不会再被迫重启。

## 6. 依赖边界

运行时只 import 一个 Harness 包：`@deepseek-ai/dsh-mcp-client`（在
`peerDependencies` 里声明，linked 安装时由 profile 的模块拦截解析到安装目录）。
其余全部走 `ctx` 服务，因此本包在 profile 里以 `link:` 方式安装也能工作，不依赖
profile 的 `node_modules` 里是否有 `@deepseek-ai/*`。

该依赖是**惰性**加载的（只有真正挂载 MCP server 时才 `import()`），所以
manifest / diff / skills / agents / commands / hooks / tools 都能在普通 Node 下
直接单测，不需要 DSH 安装路径。

## 7. 实现选择与偏差

这些是实现选择，不是规范遗漏；对行为有影响的都单独记在
[11-gaps.md](11-gaps.md) 的“刻意偏差”一节。

- **MCP 用 `ctx.plugin(McpClient, cfg)`，不用 `ctx.loader.create`**：后者会在
  Loader 根树留下没有 patch 行的条目，插件管理器会判成 unmanaged，切换插件必须
  重启；子 fiber 随本插件一起释放。
- **会话 preset 的 tool gate 是独立模块**：preset 树里的模块无法被 HMR 重载，
  把 `@techdomain-ai/dspack-loader/gate` 与主代码分开，改 `lib/*.js` 不会被迫重启。
  gate 用无参 `ctx.tools.getAll()` 的**无作用域全局工具名**计算 deny，只挡 allow
  之外的继承全局工具；preset 自己工具行注册的名字不在这个全局列表里，因此不会被
  这条 deny 挡住。细节见 [04-agents.md](04-agents.md)。
- **`expose: subagent` 在显式声明 `tools` 时用 `restrict` 收口，并额外装
  `tools.guard` 作兜底**：DSH 的 `restrict` 会过滤 agent 继承到的 preset / 全局
  工具，成功时已经能遮住 `subagent` / `subagent_fork` / `workflow` /
  `dspack_delegate`；guard 在 `restrict` 被跳过（没有可用的 allow 名）或抛错时仍在
  调用层拒绝它们。**省略 `tools` 时当前实现不调用 `restrict` 或 `guard`**；
  `startActivation` 的 `maxDepth: 1` 只约束本次创建的 child，不是子会话后续委派的
  持久上限；继承的 `subagent` / `subagent_fork` 按自己的配置或 Host 设置判断，
  `workflow` 在 DSH 0.3.0-rc.1 不受 `maxDepth` 限制。细节和边界见
  [04-agents.md](04-agents.md)。
- **skill Provider 返回 `complete: true`**：本机 Harness 只对完整快照发布目录，
  返回 `false` 会让 dspack skills 完全不可见；新鲜度由每次 `list()` 重扫保证。
- **Windows hook 用 `pwsh -NoProfile -NonInteractive -Command`**：Desktop 启动的
  进程 PATH 里常常没有 `pwsh`，按 `dsh-tool-pwsh` 的顺序探测 PowerShell 7 / 5.1。
- **指纹不含 `skills/`**：改技能正文属于内容面，不应让执行面失效。
- **包声明快照在每次成功解析时保存**：再次 `/dspack-add` 的差异对比的是上次
  载入时的声明，而不是磁盘当前内容。
- **`engines.dsh` 由 DSH 在激活前检查**：加载器不再自己做运行期版本判断；
  兼容范围与升级步骤见 [07-trust-and-registry.md](07-trust-and-registry.md)。
