# dspack 加载器文档

`@techdomain-ai/dspack-loader` 是一个 DeepSeek Harness **Host 插件**（Bundle 里的一行），
负责把按照 [`SPEC.md`](../SPEC.md) 组织的目录（能力包）解释成
DSH 原生能力。本目录按能力拆开说明：每个部分都写清 **加载模式、发现规则、
支持什么、注册到 DSH 的哪个点、什么时候生效、怎么撤销、有什么限制**。

| 文档 | 内容 |
|---|---|
| [01-architecture.md](01-architecture.md) | 加载器在 DSH 里的位置、启动/组合链路、生命周期、注册点总表、实现选择与偏差 |
| [02-skills.md](02-skills.md) | Skills：Provider 契约、目录扫描、层与优先级、目录（catalog）发布 |
| [03-mcp.md](03-mcp.md) | MCP：`mcp.json`、两种传输、`mcp-http` 与 `mcp-stdio` 的区别、工具命名 |
| [04-agents.md](04-agents.md) | Agents：从文件到索引、模型可见的动态委派说明、会话 preset、子代理启动与注入、工具裁剪、`dspack_delegate`、续聊与冷恢复注入 |
| [05-commands.md](05-commands.md) | Commands：模板渲染、注册、执行路径、与工具的区别 |
| [06-hooks.md](06-hooks.md) | Hooks：事件表、信封、决策、子进程与安全边界 |
| [07-trust-and-registry.md](07-trust-and-registry.md) | 登记记录、指纹、启动对账、`needs-review`、原子写 |
| [08-surface.md](08-surface.md) | 模型工具与斜杠命令全表、命名规则、用法示例、**输出可见性** |
| [09-troubleshooting.md](09-troubleshooting.md) | 常见现象与原因：技能看不到、命令没输出、hook 找不到 pwsh、restart-required 等 |
| [10-test-prompt.md](10-test-prompt.md) | 可直接粘贴的示例包端到端验收提示词 + 期望结果 |
| [11-gaps.md](11-gaps.md) | **缺口与验证状态**：已完成的 A 类项、测试证据、刻意偏差、规范延期、仍需人工 GUI 验证的项 |
| [12-panel.md](12-panel.md) | **Web GUI 侧边栏面板**：入口、面板字段、四个动作（详情/重扫/启用/禁用）、调用记录、数据协议、安全模型、生效方式、排错 |
| [13-distribution.md](13-distribution.md) | **分发与安装**：tarball / 目录 / Git / npm 四条路线、改名清单、对方环境要求、验收与常见失败 |
| [14-feasibility-analysis.md](14-feasibility-analysis.md) | **背景分析（非规范）**：DSH 0.2.1-rc.5 实机代码里插件加载、Skills/MCP/hooks 的可行性与热生效结论 |

另见：

- [../AGENTS.md](../AGENTS.md) —— 提交前约定：改了什么必须同步哪篇文档（文档地图）、测试与发版规则；
- [../CHANGELOG.md](../CHANGELOG.md) —— 每个版本改了什么；
- [../SPEC.md](../SPEC.md) —— dspack 能力包格式规范；
- [../GLOSSARY.md](../GLOSSARY.md) —— 术语表；
- [../tests/README.md](../tests/README.md) —— 自动化测试的覆盖范围与运行方式；
- [../README.md](../README.md) / [../README.zh.md](../README.zh.md) —— 面向使用的入口。

## 一分钟版

```text
$DSH_HOME/dspack/registry.json        ← 加载器自己的登记记录（不含在 profile 里）
        │  启动 / rescan
        ▼
dspack 目录                           ← plugin.json + skills/ + mcp.json + com.deepseek.dsh/
        │  发现 + 指纹比对
        ▼
ctx.skills.registerProvider()         每个包一个 Provider：dspack:<packId>
ctx.plugin(McpClient, cfg)            每台 server 一个子 fiber
ctx.agentPresets.register(preset)     expose: session 的 agent
agent/created → section + restrict    expose: subagent 的 agent（新建或冷恢复）
ctx.commands.register({...})          包内每个 .md 命令
ctx.on('<event>', handler)            hooks（子进程）
ctx.tools.register(...)               dspack_list / status / rescan / delegate / send_message / list_conversations
```

## 快速使用

```text
/dspack help                                  命令总览
/dspack list                                  已登记包与状态
/dspack status acme-review                    单包详情（含指纹漂移）
/dspack add E:\path\to\my-pack                信任弹窗 → 登记 → 加载
/dspack rescan acme-review                    改完文件后重扫
/dspack disable acme-review                   临时卸载，保留记录与授权
/dspack enable acme-review                    重新加载
/dspack remove acme-review                    卸载并删记录
/dspack delegate acme-review/fixer 修复 xxx    以该 agent 开子会话
```

模型侧对应 `dspack_list` / `dspack_status` / `dspack_rescan` / `dspack_delegate`，
以及 `dspack_send_message` / `dspack_list_conversations`（续聊已有子会话）；
**新增、删除、授权只对人类开放**，模型没有这些入口。

Web GUI 里还有第三个面：左侧栏 **dspack-loader** 入口，一屏看全所有包，并可直接
执行 详情 / 重扫 / 启用 / 禁用 / 登记 / 删除（登记是两步弹窗，删除有确认框）；
模型仍然没有任何登记或授权入口。见 [12-panel.md](12-panel.md)。

## 样例

[`examples/acme-review`](../examples/acme-review/README.md) 是一个五类能力齐全、
可直接 `/dspack-add` 的夹具包，含自写的 stdio MCP server 与 hook 脚本，
适合对照本文档阅读。

## 自动化测试

```bash
cd dspack-loader
npm test
```

纯逻辑与多包集成测试都不需要启动 Harness；覆盖范围、假上下文写法与新增用例的
步骤见 [../tests/README.md](../tests/README.md)。
