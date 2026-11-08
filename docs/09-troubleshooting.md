# 09 · 常见现象与排查

## 1. “skills 好像没有加载 / 找不到”

三个独立原因，按可能性排序：

**(a) 目录（catalog）没发布 —— 已修复的老问题。**
`dsh-tool-skill` 在 `agent/pre-step` 里只有拿到 `complete: true` 的 snapshot 才
写 `<available_skills>` 消息。早期实现按 SPEC 返回 `complete: false`，导致
Provider 工作正常、`skill` 工具也能按名字加载，但**模型永远收不到技能清单**。
现在返回 `complete: true`（仍然每次 list 都重扫，不缓存），catalog 会更新。

**(b) 同名被更近的层覆盖。**
读取时“全局层 + 查看者 scope 链”合并，**同名时近层直接覆盖远层**，同层内才看
rank。用户目录 `$DSH_HOME/skills/` 或 preset 内的 `dsh-skill-filesystem` 提供的
同名技能会盖住 dspack 的全局条目。验证：

```text
/dspack status acme-review     # 看 loaded: N skills
# 让模型：skill acme-triage
```

改用唯一名字（样例里 `code-review` 会撞上用户的同名技能，`acme-triage` 不会）。

**(c) 时机。**
Provider 注册后，catalog 在**下一次 `agent/pre-step`** 更新；同一回合内已经组装
好的请求不会回补。

## 2. “命令执行了，但没有输出”

见 [08-surface.md · 输出可见性](08-surface.md#输出可见性为什么有时执行了却看不到)。

**已确认的事实**：命令一定写了 `command/run` + `command/done`，`text` 就是返回值。
空白会话（还没有第一个回合）时欢迎页覆盖会话区，所以看不到。

排查方法（任选）：

- 先发一条普通消息，再敲命令；
- 让模型调 `dspack_list`（工具卡片即时渲染）；
- 看会话日志里的 `command/done.data.text`。

## 3. “`dspack_list` / `dspack_status` … 找不到”

它们**是模型工具，不是斜杠命令**。命令名一律用连字符：

```text
/dspack-list      /dspack-status    /dspack-rescan
/dspack-enable    /dspack-disable   /dspack-add
/dspack-remove    /dspack-delegate
/dspack [list|status|rescan|enable|disable|add|remove|delegate|help]
```

下划线形式（`/dspack_list`、`/dspack_status` …）**不是命令**：那是模型工具的名字，
故意不注册成命令，避免人类菜单与工具表混在一起。记不住就用 `/dspack help`。

## 4. 切换插件时提示 `restart-required` / `unmanaged-plugin`

含义：HMR 发现某个正在运行的模块（本包的文件）被改动了，但它挂在一个**不在
Loader 根树里**的条目上，无法热替换，只能重启。

原因：`expose: session` 的 preset 是一个独立的小组合树，它里面的
`dspack-gate` 行会把本包的一个模块挂进去；这个条目不在根 Loader 的 `entries()`
里，HMR 判不了。

处理：

- **gate 已拆到独立模块 `gate.js`**：改 `lib/*.js`、`index.js` 不再触发该问题；
- 只有改 `gate.js`（或仍在跑的旧版本）时才可能要求重启；
- 真正编辑本包源码时的稳妥顺序：先 `/dspack remove` 掉带 `session` agent 的包，
  再切插件；或直接重启 DSH。

## 5. hook 报 `spawn pwsh ENOENT`

Desktop 启动的 DSH 进程 PATH 里没有 `pwsh`。加载器会按
`%ProgramFiles%\PowerShell\7\pwsh.exe` → PATH → Windows PowerShell 5.1 的顺序
解析后再 `spawn`。若仍失败，说明机器上两个 PowerShell 都不在标准位置：
把 hook 的 `command` 改成绝对路径调用解释器，例如
`"C:/Program Files/PowerShell/7/pwsh.exe -NoProfile -Command ..."`。

## 6. `hooks` 目录下的 `.mjs` / `.js` / `.py` 是什么

它们是**示例 hook 脚本**，不是加载器的一部分：

- `pre-tool.mjs`：读 stdin 信封，命中 `rm -rf` 时输出
  `{"decision":"deny"}`，否则 `{"decision":"allow"}`；
- `session-start.mjs`：观察型 hook，只往 stderr 写日志。

hook 与语言无关：`hooks.json` 的 `command` 是平台 shell 命令，写 `python`、
`node`、`bash` 都行。示例用 `.mjs` 是为了让 Node 明确按 ESM 解析。

## 7. 改了 `com.deepseek.dsh/**` 就变成 `needs-review`

这是设计行为：`com.deepseek.dsh/**` 与 `manifest.trustFiles` 属于**执行面**，
一旦变化就必须重新授权。`/dspack add <path>` 重新走信任流程即可清除。
改 `skills/**` 不会影响指纹。

## 8. MCP 连不上 / 工具没出现

按顺序看：

1. `/dspack status <id>` 的 `loaded: … MCP servers` 是否为 0；
2. 信任键：stdio server 需要 `mcp-stdio`（默认关），http 需要 `mcp-http`（默认开）；
3. `type: "sse"` 不支持，会记 `mcp.transport-unsupported`；
4. `serverName` 是否撞了（同一 scope 内唯一）；
5. 连接失败会在诊断里给出 server 名与原因（`failOnStartupError: false`，不影响其他 server）。

## 9. 委派失败

- `unknown agent "x/y"`：`dspack_list` 里没有该 agent，或包处于 `missing/failed`；
- `preset … failed to activate`：包被标了 `agent.invalid`，`dspack_status` 里的
  诊断会带 `broken` 原因；
- 子代理看不到某些工具：这是 `tools` 裁剪的结果——`/dspack status` 会列出该
  agent 的抽象工具集。

## 10. 包显示 `[disabled]`，能力全都不见了

这是被 `/dspack disable`（或手改 `enabled: false`）关掉了，不是加载失败。
`/dspack enable <packId>` 会按原记录、原授权与指纹重新加载。`disable` 保留
记录和授权，`remove` 才会删除；`rescan` 不会把禁用的包变回启用。

## 11. 插件行报 `engines.dsh` 不满足

加载器的 `package.json` 声明了 `engines.dsh: "^0.2.1-rc.5"`。DSH 在激活前
检查并拒绝不兼容版本，这是预期行为，不是加载器崩溃。升级 DSH 或安装匹配范围
的加载器版本；`docs/07-trust-and-registry.md` 的“兼容性与升级”有步骤。

## 12. `icon: … (missing)` / icon 越界

`com.deepseek.dsh/manifest.json` 的 `meta.icon` 只是展示字段：

- `(missing)`：声明了但包内没有该文件，记 `manifest.invalid` warning；
- 路径指向包外：`capability.invalid` warning，`path` 留空；
- 两种情况都不影响包加载。当前没有设置页，icon 只显示文本路径。

## 13. registry 损坏

表现为 `dspack_list` 顶部出现
`registry: registry.invalid: registry is corrupt; backed up to …`。
加载器会把原文件改名为 `registry.json.corrupt-<ts>` 并从空表启动。修好内容后
可以：

- 把备份改名回 `registry.json` 后重启 DSH；或
- 什么都不做，重新 `/dspack add` 需要的包。

JSON 解析失败与结构不对都会备份；如果连备份都失败，诊断里会直接给原始错误。

## 14. 改完代码要做什么

| 改了什么 | 需要 |
|---|---|
| `skills/**` | 什么都不用；下一次 pre-step 自动可见 |
| `com.deepseek.dsh/**`、`mcp.json`、`plugin.json` | `/dspack rescan <id>`，然后 `/dspack add <path>` 解除 `needs-review` |
| `registry.json` 手工改动 | `/dspack rescan` 不会重读文件；用 `/dspack enable/disable`，或重启 DSH |
| 加载器自身源码 | 禁用/启用插件行（必要时重启，见第 4 条） |

## 15. 短命令「不能用了」，只认带参数的形式

表现：`/dspack-rescan`、`/dspack-list`、`/dspack-status` 这类不带参数的命令报
`no dspack pack with id " "`（或 `unknown subcommand ""`），而写成
`/dspack rescan <id>` 就正常。

原因：从 `/` 菜单里选中命令后，输入框常常**留下一个尾随空格**。命令名之后的
那一段空白被当成了参数，于是 `" "` 被当作 packId 去查表。

处理（0.3.0 起已修复）：命令参数统一 `trim`，空参数等于没给参数，所以
`/dspack-rescan` 与 `/dspack-rescan `（多一个空格）都等于「重扫全部」。
引号内的路径空格不受影响，例如 `/dspack add "D:\my packs\x"`。
回归用例：`tests/commands.test.mjs`。
