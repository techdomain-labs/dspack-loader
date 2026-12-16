<h1 align="center">@techdomain-ai/dspack-loader</h1>

<p align="center"><strong>面向 DeepSeek Harness 的插件包加载器</strong></p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <a href="https://github.com/techdomain-labs/dspack-loader/actions/workflows/test.yml"><img src="https://github.com/techdomain-labs/dspack-loader/actions/workflows/test.yml/badge.svg" alt="test"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="license: MIT"></a>
</p>

`@techdomain-ai/dspack-loader` 为 DeepSeek Harness（DSH）带来类似 Claude Code、Codex 的插件加载体验：把可复用的能力整理成独立插件包，登记后即可在会话中使用其中的 skills、MCP 工具、agents、commands 和 hooks，无需重装 DSH profile，也无需重启。插件包的公共格式遵循 [Agent Plugins 1.0 规范](https://agent-plugins.org/specification?spm=5176.28103460.0.0.42262988y3vWNz)：包根使用 `plugin.json`，并在标准位置提供 `skills/` 与 `mcp.json`；DSH 专属能力放在 `com.deepseek.dsh/` 目录中。

> **加载器和插件包是两个概念。** `dspack-loader` 是安装在 DSH 里的加载器（本身是一个 DSH 插件）；dspack 是它登记的能力包。加载器不会把包复制进 profile，登记记录保存在 `$DSH_HOME/dspack/registry.json`。这里的“类似 Claude Code、Codex”指插件的加载和使用方式；本加载器不解析这两个客户端的专属插件格式。

## 安装

**当前发布：** `v0.4.2`（包版本 `0.4.2+dsh0.3.0-rc.1`）<br>
**支持的 DSH：** `engines.dsh: ^0.3.0-rc.1`，即 `>=0.3.0-rc.1 <0.4.0`。本版以 DSH `0.3.0-rc.1` 为验证基线。版本号中的 `+dsh0.3.0-rc.1` 是构建标记；能否启用由 `engines.dsh` 决定，不满足时 DSH 会拒绝启用本插件。

### 从 GitHub 安装（推荐）

Desktop 中打开左侧 **插件 → 添加插件**，填入：

```text
github:techdomain-labs/dspack-loader#v0.4.2
```

终端中的 web / headless / sdk 等 profile 使用：

```text
dsh plugin add github:techdomain-labs/dspack-loader#v0.4.2

# 不是默认 profile 时：
dsh plugin --profile <name> add github:techdomain-labs/dspack-loader#v0.4.2
```

请固定一个发布 tag，不要用会移动的 `#Develop`。安装完成后**重启 DSH 并刷新页面**，因为 Host 部分在启动时加载。装好后可以这样确认：

1. 插件页里有已启用的 `dspack-loader`；
2. 在 Web GUI 中，左侧栏出现 `dspack-loader` 面板入口；
3. 会话里执行 `/dspack help` 能看到命令说明。

此时 `/dspack list` 显示 `0 registered packs` 是正常的：加载器只是入口，还没有登记任何插件包。继续看下一节即可。

安装前还需要确认：

- 从 Git 地址安装时，`PATH` 上有 `git`，并能访问仓库主机。
- 不需要单独安装 Node.js，也不需要构建：加载器运行在 DSH 自带的 Node 上，浏览器部分已随包提供。
- 支持 Windows 与 POSIX。插件包里的 hook 在 Windows 上通过 `pwsh` 运行，在其他平台上通过 `bash -c` 运行；只有使用 hook 时才需要对应的 shell。
- `dsh plugin add` 也接受本地绝对目录、`.tgz` 和注册表包名等其他来源，区别与排错见[分发文档](docs/13-distribution.md)。

## 快速开始

仓库自带一个可直接运行的完整示例包 [`examples/acme-review`](examples/acme-review/README.md)。先取得仓库，例如：

```text
git clone https://github.com/techdomain-labs/dspack-loader.git E:/packs/dspack-loader
```

然后**在 DSH 会话的输入框里**登记示例包，把路径换成示例目录在你机器上的绝对路径：

```text
/dspack add E:/packs/dspack-loader/examples/acme-review
```

信任弹窗会先列出将要加载的能力，以及将要运行的 MCP、hook 命令。按需勾选授权即可；想体验示例的全部能力，就勾选全部六类。默认勾选的是 skills、agents、HTTP MCP，**stdio MCP、commands、hooks 默认不勾选**。

授权后检查：

```text
/dspack list
/dspack status acme-review
```

再试试示例包提供的几类能力：

```text
用 acme-triage 分析这个测试失败的原因
调用 acme-review 的 echo 工具，内容是 hello
让 acme-review/fixer 检查 README.md 的拼写，只列出问题
/review README.md
```

前三个是在和 AI 对话，最后一个是你直接输入的包内命令。不知道包 id 或命令时，先执行 `/dspack list` 和 `/dspack help`。

## 添加自己的插件包

一个 dspack 就是一个含 `plugin.json` 的目录。最快的方式是把 [`examples/acme-review`](examples/acme-review/README.md) 复制为 `E:/packs/my-pack`，保留需要的文件并改写；也可以从下面的最小结构开始：

```text
my-pack/
├── plugin.json                         # 必需：Agent Plugins 1.0 根清单
├── skills/
│   └── my-skill/SKILL.md
├── mcp.json                            # 可选：MCP servers
└── com.deepseek.dsh/                   # 可选：DSH 专属能力
    ├── manifest.json
    ├── agents/
    ├── commands/
    └── hooks/hooks.json
```

`plugin.json` 至少写明规范地址和包名：

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "my-pack",
  "version": "1.0.0",
  "description": "My DeepSeek Harness plugin pack"
}
```

`name` 建议只使用小写字母、数字和连字符，并保持唯一；它会被规范化成包 id。各类能力放在固定位置：

| 想提供的能力 | 文件位置 |
|---|---|
| Skills | `skills/<name>/SKILL.md` |
| MCP servers | 包根的 `mcp.json` |
| Agents | `com.deepseek.dsh/agents/<name>.agent.md` |
| Commands | `com.deepseek.dsh/commands/<name>.md` |
| Hooks | `com.deepseek.dsh/hooks/hooks.json` |

`com.deepseek.dsh/manifest.json` 可选，用来声明扩展能力路径、展示信息和额外的信任文件。完整的字段、模板语法和事件协议见 [SPEC.md](SPEC.md) 及下文的分类文档。

写好后，在 DSH 中输入：

```text
/dspack add E:/packs/my-pack
```

检查信任弹窗中的内容和将要运行的命令，再勾选需要的能力。**登记、重新授权和删除只能由你完成**，模型没有这些工具。

后续改动这样处理：

| 你改了什么 | 要做什么 |
|---|---|
| 只改了 `skills/**` 的正文 | 下一次模型步骤会自动重读，无需操作 |
| `plugin.json`、`mcp.json`、agents、commands、hooks 等执行面文件 | 执行 `/dspack rescan <packId>`；指纹变化后状态会变为 `needs-review`，此时按提示再用 `/dspack add <同一路径>` 查看差异并重新授权 |
| 想临时停用 | `/dspack disable <packId>`，记录与授权保留；`/dspack enable <packId>` 重新加载 |
| 想彻底移除 | `/dspack remove <packId>`，卸载能力并删除登记记录 |

处于 `needs-review` 时，MCP 与 hooks 会停止加载；已经授权的 skills、agents、commands 仍可继续使用，直到你复核改动。

> **信任边界：** 加载器运行在 DSH Host 进程中，插件包可以配置 MCP 子进程和 hook 命令。只登记你信任的来源，并在授权前看清弹窗里的实际命令；加载器不提供沙箱。

## 命令

在会话输入框里直接输入以下命令：

| 命令 | 作用 |
|---|---|
| `/dspack` 或 `/dspack list` | 列出已登记的包、状态、授权、已加载数量和诊断 |
| `/dspack status <packId>` | 查看一个包的详情：指纹、漂移文件、五类能力和诊断 |
| `/dspack add <绝对路径>` | 检查目录，经信任弹窗授权后登记并加载；对已有包再次执行可复核并重新授权 |
| `/dspack rescan [packId]` | 从磁盘重读一个包；省略 `packId` 时重读全部 |
| `/dspack enable <packId>` | 重新加载已停用的包，保留授权和指纹 |
| `/dspack disable <packId>` | 卸载该包的全部能力，但保留登记记录与授权 |
| `/dspack remove <packId>` | 经确认后卸载该包并删除登记记录 |
| `/dspack delegate <packId>/<name> <prompt>` | 把任务直接交给包内 agent，作为子会话运行 |
| `/dspack help` | 显示命令说明 |

短形式只是便捷写法：`/dspack-list`、`/dspack-status`、`/dspack-add`、`/dspack-rescan`、`/dspack-enable`、`/dspack-disable`、`/dspack-remove`、`/dspack-delegate`。

- `<packId>` 来自 `/dspack list`，例如 `acme-review`。
- agent 的 `<name>` 来自 `/dspack status <packId>` 的 `agents` 段；完整引用写成 `<packId>/<name>`，例如 `acme-review/fixer`。
- 人类命令使用连字符（`/dspack-list`），模型工具使用下划线（`dspack_list`）；两套名字不互通。

在 Web GUI 中，左侧栏还有 **dspack-loader** 面板：一屏查看所有已登记的包，并可直接执行详情、重扫、启用、停用、登记和删除，不需要记命令。每次操作结果显示在面板下方的调用记录中；模型侧同样没有登记和授权入口。

## 通过 AI 使用

你不必记住模型工具名。直接用自然语言说需求，模型会选择并调用相应工具：

| 模型工具 | 用途 | 可以这样说 |
|---|---|---|
| `dspack_list` | 列出已登记的包及其状态、授权和诊断 | “现在加载了哪些 dspack 包？” |
| `dspack_status` | 查看某个包的详细状态和诊断 | “看看 acme-review 的状态和诊断。” |
| `dspack_rescan` | 从磁盘重扫一个包或全部包 | “重新扫描 acme-review 的改动。” |
| `dspack_delegate` | 把任务交给包内 agent 的子会话 | “让 acme-review/fixer 检查 README.md 的拼写，只列出问题。” |
| `dspack_list_conversations` | 列出当前已加载 dspack agent 的可继续会话 | “列出还有哪些 fixer 会话。” |
| `dspack_send_message` | 继续一个已有的 dspack 子会话 | “继续刚才那个 fixer 会话，再检查一次 README.md。” |

`dspack_delegate` 的工具说明会列出当前可委派的 agent；建议在自然语言里写出完整的 `<packId>/<name>`，避免模型猜错。委派任务异步运行，结果稍后会作为消息回到当前会话，继续对话即可使用结果。当前有可委派 agent 时才提供这个工具。

每次 `dspack_delegate` 都会开**新**会话。要在同一个子会话里继续做事，把它的 `subagentId`（来自上次委派结果或 `dspack_list_conversations`）交给 `dspack_send_message`；空闲或已结束的子会话由 DSH 冷恢复，dspack 注入的正文和工具范围仍然有效。

模型可以查询、重扫和委派，但**不能登记、删除或修改授权**。这些操作只能由人通过 `/dspack add`、`/dspack remove` 或 Web GUI 面板完成。

包内不同能力的触发方式：

| 包内能力 | 怎么使用 |
|---|---|
| Skill | 向模型描述任务并提到技能名，例如“用 acme-triage 分析这个测试失败的原因”；模型会加载对应技能 |
| MCP 工具 | 授权后直接让模型调用，例如“调用 acme-review 的 echo 工具，内容是 hello” |
| Agent | 用自然语言请模型委派，或直接执行 `/dspack delegate <packId>/<name> <prompt>`；`expose: session` 的 agent 还可以在新建会话时选为会话模式 |
| Command | 由你直接输入包里的命令，例如 `/review README.md`；它会把渲染后的内容交给模型 |
| Hook | 授权后在声明的事件上自动运行，不需要模型调用；例如示例 hook 会拒绝包含 `rm -rf` 的 shell 命令 |

## 文档路径索引（技术实现文档）

这份 README 只负责介绍、安装和上手。下面才是按主题拆分的**具体技术实现文档**；命令参数、字段名、默认值、加载与卸载语义、安全边界和排错细节以它们及源码为准。技术文档目前为中文。

| 路径 | 内容 |
|---|---|
| [docs/README.md](docs/README.md) | 技术文档总索引与一分钟模型 |
| [docs/01-architecture.md](docs/01-architecture.md) | 加载器在 DSH 中的位置、生命周期、注册点与实现选择 |
| [docs/02-skills.md](docs/02-skills.md) | Skills 的发现、映射、优先级与冲突处理 |
| [docs/03-mcp.md](docs/03-mcp.md) | MCP 配置、传输方式、挂载、工具命名与信任 |
| [docs/04-agents.md](docs/04-agents.md) | Agent preset、子会话注入、工具裁剪与委派 |
| [docs/05-commands.md](docs/05-commands.md) | 包内命令的解析、模板渲染、注册与执行 |
| [docs/06-hooks.md](docs/06-hooks.md) | Hook 事件、信封、决策、子进程与安全边界 |
| [docs/07-trust-and-registry.md](docs/07-trust-and-registry.md) | 登记记录、指纹、启动对账、`needs-review` 与原子写入 |
| [docs/08-surface.md](docs/08-surface.md) | 命令与工具全表、示例、命名边界与输出可见性 |
| [docs/09-troubleshooting.md](docs/09-troubleshooting.md) | 常见故障与处理 |
| [docs/10-test-prompt.md](docs/10-test-prompt.md) | 示例包的端到端验收提示词与期望结果 |
| [docs/11-gaps.md](docs/11-gaps.md) | 已知缺口、刻意偏差与测试覆盖状态 |
| [docs/12-panel.md](docs/12-panel.md) | Web GUI 面板、宿主路由、数据协议与安全模型 |
| [docs/13-distribution.md](docs/13-distribution.md) | 分发方式、其他安装途径、改名清单与安装排错 |
| [docs/14-feasibility-analysis.md](docs/14-feasibility-analysis.md) | 历史可行性分析（背景资料，非规范） |
| [SPEC.md](SPEC.md) | dspack 包格式、信任模型与扩展约定 |
| [GLOSSARY.md](GLOSSARY.md) | 术语表 |
| [tests/README.md](tests/README.md) | 自动化测试覆盖范围与运行方式 |
| [AGENTS.md](AGENTS.md) | 贡献约定、文档地图、测试与发布流程 |
| [CHANGELOG.md](CHANGELOG.md) | 各版本的可观察变更 |

许可证：[MIT](LICENSE)。
