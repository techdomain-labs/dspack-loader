# 06 · Hooks

## 加载模式

hook 是**短生命周期子进程**：在指定的 DSH 事件上启动，读 stdin 的 JSON 信封，
把**唯一**的 JSON 决策写到 stdout，日志走 stderr。加载器按事件挂一个
`ctx.on(event, handler)`，handler 里按包、按声明顺序串行跑子进程。

hook 是宿主级代码，不受会话沙箱限制，因此：

- 默认关闭，逐包授权（信任键 `hooks`）；
- 指纹覆盖 `hooks.json` 与脚本文件，任何改动都会让执行面失效直到重新授权。

## 文件格式

`com.deepseek.dsh/hooks/hooks.json`：

```json
{
  "version": 1,
  "hooks": {
    "tools/pre-execute": [
      {
        "matcher": "^(pwsh|bash)$",
        "command": "node com.deepseek.dsh/hooks/pre-tool.mjs",
        "cwd": ".",
        "timeoutSec": 5,
        "onError": "deny",
        "env": { "PYTHONIOENCODING": "utf-8" },
        "enabled": true
      }
    ],
    "session/created": [
      { "command": "node com.deepseek.dsh/hooks/session-start.mjs" }
    ]
  }
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `version` | 是 | 只接受 `1` |
| `command` | 是 | 字符串，走平台 shell |
| `matcher` | 否 | 正则，匹配**工具名**；只对 `tools/*` 事件有意义 |
| `cwd` | 否 | 包内相对路径，默认包根；realpath 必须在包内 |
| `timeoutSec` | 否 | `0.1–60`，pre 默认 5，post 默认 10 |
| `onError` | 否 | pre: `allow`/`deny`；post: `accept`/`block`；默认放行 |
| `env` | 否 | 追加环境变量，支持 `${DSPACK_ROOT}` 等展开 |
| `enabled` | 否 | `false` 跳过该条 |

## 支持的事件

| 事件 | 模式 | 允许的决策 |
|---|---|---|
| `tools/pre-execute` | waterfall | `allow` / `deny` / `ask` |
| `tools/post-execute` | waterfall | `accept` / `block` |
| `tools/result` | emit | 只观察，忽略 stdout |
| `session/created` | emit | 只观察 |
| `agent/created` | serial | 只观察 |
| `agent/turn-stopping` | serial | 只观察 |

决策合并：按声明顺序串行；**首个 `deny`/`block` 生效**；没有硬拒绝时若有
`ask` 则合并为一个 `ask`。

## 子进程协议

**启动**（Windows / 其他）：

```text
pwsh -NoProfile -NonInteractive -Command <command>
bash -c <command>
```

> Desktop 启动的 DSH 进程 PATH 里常常没有 `pwsh`，加载器会按
> `dsh-tool-pwsh` 的顺序解析：`%ProgramFiles%\PowerShell\7\pwsh.exe` →
> PATH 里的 `pwsh.exe` → `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`。

**stdin 信封**：

```json
{
  "dspack": { "id": "acme-review", "root": "E:/work/plugins/acme-review" },
  "event": "tools/pre-execute",
  "session": { "id": "…" },
  "agent": { "id": "…", "preset": "standard" },
  "tool": { "name": "pwsh", "arguments": { "command": "npm test" } }
}
```

- `tools/post-execute`、`tools/result` 额外带 `result: { text, truncated }`
  （JSON 序列化上限 64 KiB，超限标 `truncated: true`）。
- `agent/created` 带 `source`（`startup|resume|clear|compact`）与可选 `parentSession`。
- `agent/turn-stopping` 带 `turn`。
- `session/created` 不带 `source`：该事件在本版本不提供启动来源。

**stdout 决策**：

```json
{ "decision": "deny", "reason": "writes are not allowed" }
{ "decision": "ask", "reason": "run tests?", "displayReason": { "en": "…", "zh": "…" } }
{ "decision": "block", "feedback": "output rejected by policy" }
{ "decision": "allow" }
{ "decision": "accept" }
```

**环境**：

1. 先按 DSH 规则清洗父环境（凭据类键、`DSH_*`）；
2. 注入 `DSPACK_ROOT`、`DSPACK_ID`、`DSPACK_EVENT`、`DSH_SESSION_ID`、
   `DSH_AGENT_ID`、`DSH_TOOL_NAME`（仅工具事件）；
3. 再合并 `hooks.json` 的 `env`（值里可写 `${DSPACK_ROOT}`）。

**超时与失败**：超时先 `abort` 再 `terminate`，按 `onError` 处理；非零退出、
stdout 非 JSON、超过 64 KiB 同样按 `onError`。

## 注册到 DSH 的细节

| 项 | 说明 |
|---|---|
| 挂载 | `ctx.on(event, handler)`，只在有包声明该事件时才挂 |
| 归属 | 插件 fiber；卸载/禁用自动撤销 |
| 顺序 | 包按登记顺序，包内按数组顺序 |
| 生效 | 立即（下一个工具调用/事件） |
| 撤销 | `rescan`/卸载后 `sync()` 重挂 |

## 示例脚本

项目里有两个可直接运行的脚本，也是“stdin 信封 + stdout 决策”的最小示例：

- [`examples/acme-review/com.deepseek.dsh/hooks/pre-tool.mjs`](../examples/acme-review/com.deepseek.dsh/hooks/pre-tool.mjs)
  —— 命中 `rm -rf` 时返回 `deny`；
- [`examples/acme-review/com.deepseek.dsh/hooks/session-start.mjs`](../examples/acme-review/com.deepseek.dsh/hooks/session-start.mjs)
  —— 观察型 hook，只写 stderr。

扩展名用 `.mjs`/`.cjs` 只是为了让 Node 按 ESM/CJS 解析；hook 本身不要求任何
语言，`command` 是什么就执行什么（python、node、bash 都可以）。

## 限制

- 不能修改工具参数（本版本 `tools/pre-execute` 没有改写能力的决策）。
- `agent/turn-stopping` 没有 continue 语义，只能观察。
- 一条 hook 一个进程，没有常驻/批处理模式；高频事件的成本要自己评估。
- 观察型事件忽略 stdout，只记录退出码与 stderr。
