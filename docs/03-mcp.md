# 03 · MCP

## 加载模式

**一台 server = 一个 `dsh-mcp-client` 子 fiber**：

```js
const fiber = ctx.plugin(McpClient, { transport: 'stdio', serverName, command, args, env, cwd })
await fiber.await()          // 连接 + 首次 tools/list 完成
// 卸载：await fiber.dispose() → 关闭 transport / 杀子进程 / 注销工具
```

`mcp.json` 里的每个 server 独立启动；一台失败只影响它自己（`failOnStartupError:
false`），不会拖垮其他 server 或其它能力。

## 支持的内容

```json
{
  "mcpServers": {
    "github": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_TOKEN": "..." },
      "cwd": "."
    },
    "web": {
      "type": "streamable-http",
      "url": "http://localhost:3000/mcp",
      "headers": { "Authorization": "Bearer ..." }
    }
  }
}
```

- `type`：`stdio` / `streamable-http`（也接受 `http`）。省略时按 `command`/`url` 推断。
- **不支持 SSE**：`type: "sse"` 记 `mcp.transport-unsupported` 诊断并跳过该 server。
- `cwd` 默认包根，必须是包内路径（realpath 校验，禁止 `..` 逃逸）。

## `mcp-http` 与 `mcp-stdio` 为什么分开授权

两者的**危险面完全不同**：

| | `streamable-http` | `stdio` |
|---|---|---|
| server 在哪里运行 | 远端/容器，你连过去 | **本机**，由加载器 `spawn` 子进程 |
| 加载器给它的权限 | 只有一个 URL + 请求头 | 你的用户权限 + 工作目录 |
| 能做什么 | 通过 HTTP 提供工具 | 读写本机文件、执行命令、访问网络 |
| 凭证来源 | `headers` 显式给出 | `env` 显式给出，其余按 DSH 规则清洗 |
| 默认授权 | **开** | **关** |

所以 `mcp-http` 和 `mcp-stdio` 是两个独立的信任键：允许连远端 HTTP server
并不等于允许在本机执行任意 `npx` 包。默认值（`mcp-http: true`、`mcp-stdio:
false`）就是这个意思；要跑本地 stdio server，必须在 `/dspack add` 的信任弹窗里
显式勾选 `mcp-stdio`。

`capabilities.mcp.enabled: false` 则整体关闭 MCP 能力，无论信任键怎么给。

## serverName 与工具名

- `serverName = "<packId>__<name>"`，必须匹配 `[A-Za-z0-9_-]{1,32}`；
  超长时截断并追加 6 位 hash（保证唯一且稳定）。
- 最终工具名由 DSH 生成为 `mcp__<serverName>__<rawTool>`，
  例如 `mcp__acme-review__echo__echo`。
- 同一 scope 内 `serverName` 重复会让第二个实例启动失败；包内重名由
  `uniqueServerName()` 追加 `-2` 后缀避免。

## 注册到 DSH 的细节

| 项 | 说明 |
|---|---|
| 挂载点 | `ctx.plugin(McpClient, config)`，子 fiber 属于加载器 |
| 生效时机 | 连接完成后立即注册工具；模型在下一次请求看到 |
| 工具表变化 | 由官方 client 处理 `tools/list_changed`，整代原子替换 |
| 卸载 | `fiber.dispose()`：关 transport、杀 stdio 子进程、注销工具 |
| 与 preset 的关系 | MCP 工具在全局层；`expose: session` 的 preset 会被 `gate.js` 过滤，`tools` 里写了 `mcp` 才会放进 allow 名单 |

## 生命周期

| 动作 | 结果 |
|---|---|
| 授权 `mcp-*` 并加载 | 启动 server、连接、注册工具 |
| `rescan` | 关闭旧 fiber、按新配置重启 |
| 指纹漂移 → `needs-review` | **不加载 MCP**（执行面不可信），旧 fiber 已关闭 |
| 卸载包 / 禁用插件 | 子进程终止、工具消失 |

## 限制

- 一台 server 一个 fiber，不支持热改单台 server 的参数：rescan 会重启它。
- 没有 SSE。
- stdio 子进程环境先按 DSH 规则清洗（凭据类与 `DSH_*`），`env` 里显式给出的值才会保留。
- MCP 工具名如果超长或被替换字符，会带 hash 后缀；提示词里应使用 `ctx.tools`
  实际可见的名字而不是自己拼。
