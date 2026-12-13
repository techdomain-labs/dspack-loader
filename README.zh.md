# @techdomain-ai/dspack-loader（中文版）

> English: [README.md](README.md)。本文与英文版同步，侧重“怎么用”；实现细节在
> [docs/](docs/README.md)。

[![test](https://github.com/techdomain-labs/dspack-loader/actions/workflows/test.yml/badge.svg)](https://github.com/techdomain-labs/dspack-loader/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

把 **dspack 能力包**装进 DeepSeek Harness。一个包就是一个目录：`plugin.json`
加上可选的 `skills/`、`mcp.json`、`com.deepseek.dsh/`（agents、commands、
hooks）。登记之后，包里的能力直接出现在对话里，不需要重装 profile，也不需要重启。

- **它是什么**：profile 里的一行 Host 插件 `dspack-loader`。
- **它不是什么**：不往 DSH profile 里复制任何东西；自己的状态只有
  `$DSH_HOME/dspack/registry.json`。
- **谁能改信任**：只有你。模型只有查看/委派工具，没有 add/remove/授权入口。
- **Web GUI 里的样子**：左侧栏多一个 **dspack-loader** 入口（与「自动化任务」
  「SSH」同层），点开一屏看全所有已登记包的状态、路径、授权、已加载计数和诊断，
  并能直接**详情 / 重扫 / 启用 / 禁用 / 登记 / 删除**：登记是两步弹窗（先检查
  目录、再勾选能力），删除有确认框；每次调用的结果在下方调用记录里各占一张
  小卡片。细节见 [docs/12-panel.md](docs/12-panel.md)。

## 安装

### 前置条件

| 要求 | 说明 |
|---|---|
| DeepSeek Harness | `0.3.0-rc.1` 或更新（声明为 `engines.dsh: ^0.3.0-rc.1`；版本不满足时 DSH 在激活前就拒绝，而不是运行期报错） |
| 仅 Git 安装需要 | `PATH` 上有 `git`，且能访问仓库主机 |
| Node.js | 不需要单独装：插件用 DSH 自带的 Node 运行；22.8+ 只是测试脚本的下限 |
| 操作系统 | Windows 或 POSIX。hook 命令在 Windows 走 `pwsh`，其他平台走 `bash -c` |

**没有构建步骤**：`lib/client.js` 是预构建的浏览器模块，Git 安装不会触发
`prepare`，也不需要给 pnpm 放行构建脚本。

### 从 GitHub 安装（推荐）

务必 pin 一个发布 tag——装 `#Develop` 等于装当时那一刻的 HEAD，不可复现。

```text
# Desktop：左侧栏「插件」→「添加插件」，填：
github:techdomain-labs/dspack-loader#v0.4.2

# 终端里（web / headless / sdk 等非 desktop profile）：
dsh plugin add github:techdomain-labs/dspack-loader#v0.4.2
# 不是默认 profile 时：dsh plugin --profile <name> add …
```

「添加插件」和 `dsh plugin add` 接受同一组 spec：Git 地址
（`github:owner/repo#ref`、`git+https://…#ref`、`https://github.com/owner/repo#ref`）、
绝对本地目录、`*.tgz`、注册表包名。

装完**重启 DSH**，再刷新页面（Host 半边在启动时加载）。装对了会同时看到三处：

```text
1. 插件页            → 有 `dspack-loader` 这一行，且已启用
2. 左侧栏            → 出现 `dspack-loader` 入口（和 自动化任务 / SSH 同层）
3. 会话里            → /dspack help 有输出
```

`/dspack list` 显示 `dspack · 0 registered packs` 是**正常**的：加载器只是壳，
还没有登记任何能力包。接着看[快速开始](#快速开始)登记一个。

### 其他安装来源

| 你手里有 | 在同一个对话框 / `dsh plugin add` 里填 |
|---|---|
| 磁盘上的源码目录 | 它的**绝对路径**（`dsh plugin add E:\path\dspack-loader`） |
| `npm pack` 出的 tgz | tgz 的绝对路径 |
| 已发布的包 | `@techdomain-ai/dspack-loader@0.4.2` |

目录安装是 `link:`：源目录被移动或删除后插件会加载失败；tgz / npm 装的是副本。
四条路线的取舍、发版清单和失败对照表见
[docs/13-distribution.md](docs/13-distribution.md)。

> **信任边界**：加载器跑在 Host 进程里，能替你启动 MCP 进程和 hook 命令。
> 只从你信任的来源安装，优先 pin tag 而不是跟分支。

装完不生效时：

| 现象 | 原因 | 处理 |
|---|---|---|
| 插件页没有 `dspack-loader` 这一行 | Host 半边只在启动时加载 | 重启 DSH，再刷新页面 |
| 安装被拒，提示 `incompatible-version` | DSH 早于 `^0.3.0-rc.1` | 升级 DSH；或用 [docs/13-distribution.md](docs/13-distribution.md) 里的精确版本豁免 |
| Git 安装超时 | 没有 `git`，或连不上主机 | 装 Git；或改用 Release 里的 tgz |
| `/dspack list` 一直是空表 | 加载器装好了，但还没登记包 | `/dspack add <包目录绝对路径>` |

## 快速开始

```text
1. 登记一个包（绝对路径）：
   /dspack add E:\work\packs\acme-review

   弹窗会列出将要加载的 skills、MCP servers、agents、commands 和 hooks，
   并让你选择授权哪些能力。

2. 看现在装了什么：
   /dspack list
   /dspack status acme-review

3. 用起来：
   “用 acme-triage 分析这个测试失败的原因”          ← skill
   “调用 acme-review 的 echo 工具，内容是 hello”    ← MCP 工具
   “让 acme-review/fixer 修一下 README”             ← agent（子会话）
   /review src/app.ts                               ← 包里的命令
```

手边没有包？[`examples/acme-review`](examples/acme-review/README.md) 是五类
能力齐全、可以直接登记的示例。

## 命令

所有操作都能从 `/dspack` 进入；短形式只是方便。**命令用连字符**，模型的工具用
**下划线**。

| 命令 | 作用 |
|---|---|
| `/dspack` 或 `/dspack list` | 已登记包、状态、授权、加载计数、诊断 |
| `/dspack status <packId>` | 单包详情：指纹、漂移、skills、MCP、agents、commands、hooks、诊断 |
| `/dspack add <绝对路径>` | 检查 → 信任弹窗 → 登记并加载（对已有包 = 重新授权） |
| `/dspack rescan [packId]` | 从磁盘重读一个包或全部包 |
| `/dspack enable <packId>` | 重新加载被禁用的包；授权与指纹保留 |
| `/dspack disable <packId>` | 卸载全部能力，但保留记录与授权 |
| `/dspack remove <packId>` | 确认后卸载并删除记录 |
| `/dspack delegate <packId>/<name> <prompt>` | 从输入框把任务交给包里的 agent |
| `/dspack help` | 在会话里显示同一份命令说明 |

短形式：`/dspack-list`、`/dspack-status`、`/dspack-add`、`/dspack-rescan`、
`/dspack-enable`、`/dspack-disable`、`/dspack-remove`、`/dspack-delegate`。

两个占位符（<packId>和<name>）从哪来：

```text
/dspack list                → acme-review          ← <packId>
/dspack status acme-review  → agents:
                                - fixer (subagent)  ← <name>；完整写法 acme-review/fixer
                                - reviewer (session) ← <name>；完整写法 acme-review/reviewer
```

两种 agent 都能被委派；`expose: session` 只是额外允许你把它选为新会话的模式。

## 一个包能带来什么

| 包内位置 | 你得到 | 怎么用 |
|---|---|---|
| `skills/<name>/SKILL.md` | 进入全局技能目录的 skill | 对模型说，或让模型自己选 |
| `mcp.json` | 名为 `mcp__<packId>__<server>__<tool>` 的工具 | 让模型调用 |
| `com.deepseek.dsh/agents/*.agent.md` | 会话模式 / 可委派的 agent | 新建会话时选模式，或 `dspack_delegate` / `/dspack delegate` |
| `com.deepseek.dsh/commands/*.md` | 形如 `/review` 的命令 | 直接敲命令 |
| `com.deepseek.dsh/hooks/hooks.json` | 工具与会话事件的 hook（子进程） | 在声明的事件上自动执行 |

stdio MCP 与 hooks 会启动本地进程，所以信任弹窗里**默认不勾选**；HTTP MCP、
skills、agents 默认勾选。

## 日常用法

### 在对话里用

模型能看到 `dspack_list`、`dspack_status`、`dspack_rescan`，以及（有 agent
时）`dspack_delegate`。直接说需求即可：

```text
“现在装了哪些 dspack 包？”                    → dspack_list
“看下 acme-review 的详情”                      → dspack_status
“重扫 acme-review”                             → dspack_rescan
“让 acme-review/fixer 检查 README 的拼写”      → dspack_delegate
```

### 包改了之后

| 你改的是 | 要做什么 |
|---|---|
| `skills/**` 里的正文 | 什么都不用做：下一次模型步会重读目录 |
| `mcp.json`、agents、commands、hooks、manifest | `/dspack rescan <packId>` |
| 任何进入信任指纹的文件 | `/dspack add <同一路径>`，看差异并重新授权 |

改了执行面文件（MCP、hooks、agents、commands、manifest）后，包会变成
`needs-review`：MCP 与 hooks 停用，直到你用 `/dspack add` 重新授权。已经授权的
skills、agents、commands 在此期间照常工作。

### 临时关掉一个包

```text
/dspack disable acme-review     → 卸载全部能力，保留记录与授权
/dspack enable acme-review      → 重新加载
/dspack remove acme-review      → 卸载并删除记录
```

`disable` 是“先不用”，`remove` 是“彻底忘掉”。

### 排查“为什么没加载”

```text
/dspack status acme-review
```

底部诊断会给出代码和文件，例如 `capability.conflict`（后加载的包声明了同名
skill 或命令）、`trust.needs-review`（指纹漂移）、`pack.id-conflict`、
`hook.invalid`、`mcp.transport-unsupported`。`dspack_list` 会把同样的代码给模型看。

## 配置

不配置也能用。要挪动登记文件时：

```yaml
- id: dspack-loader
  name: '@techdomain-ai/dspack-loader'
  config:
    registryPath: 'E:/dsh/dspack/registry.json'   # 默认 $DSH_HOME/dspack/registry.json
    dshHome: 'C:/Users/me/.dsh'                   # 默认 $DSH_HOME，其次 ~/.dsh
```

## 环境要求

- DeepSeek Harness `^0.3.0-rc.1`（`engines.dsh` 声明；版本不满足时 DSH 在激活前
  拒绝，而不是运行期报错）。范围里必须写出预发布后缀：`^0.3.0` 会拒绝
  `0.3.0-rc.1`，`^0.3.0-rc.1` 才接受它。
- **这一版对着哪个 DSH 测的**写在 `package.json` 的两处：
  - `engines.dsh` 是**强制**的 SemVer 范围，DSH 只认它；
  - `version` 带一个 `+dsh<版本>` 的 build metadata 后缀，例如
    `0.4.2+dsh0.3.0-rc.1`。`+` 之后不参与排序，所以 `0.4.2` 与
    `0.4.2+dsh0.3.0-rc.1` 是同一个版本号——它只是给人看的提示，
    真正生效的是 `engines.dsh`。
- Node.js 22.8 或更新（测试运行参数需要）。
- 从 Git 地址安装时，需要 Git 且能访问仓库主机。
- Windows 或 POSIX 主机。Windows 下 hook 走 `pwsh`，其他平台走 `bash -c`。

### 升级与卸载

| 安装方式 | 升级 | 卸载 |
|---|---|---|
| Git tag | 装新 tag（`github:techdomain-labs/dspack-loader#vX.Y.Z`）→ 重启 DSH | 插件页移除这一行；CLI profile 还要把 `dsh.profile.bundles` 里那条删掉 |
| 本地目录（`link:`） | 改源目录 → 重启 DSH 或开关插件行 | 插件页移除；源目录不动 |
| tgz / npm | 先卸载，再装新版 | 插件页移除 |

升级加载器**不会**清空 `$DSH_HOME/dspack/registry.json`：已登记的包都还在，
指纹没变的照常 `ok`；指纹变了的（或新版本算法变动导致重算）显示 `needs-review`，
重新 `/dspack add <路径>` 授权即可，记录与授权都不丢。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/README.md](docs/README.md) | 文档索引与一分钟模型 |
| [docs/01-architecture.md](docs/01-architecture.md) | 加载器在 DSH 里的位置、生命周期、注册点 |
| [docs/02-skills.md](docs/02-skills.md) · [03-mcp.md](docs/03-mcp.md) · [04-agents.md](docs/04-agents.md) · [05-commands.md](docs/05-commands.md) · [06-hooks.md](docs/06-hooks.md) | 每类能力一篇 |
| [docs/07-trust-and-registry.md](docs/07-trust-and-registry.md) | 记录、指纹、启动对账、`needs-review`、升级步骤 |
| [docs/08-surface.md](docs/08-surface.md) | 命令与工具全表、逐条示例、输出可见性 |
| [docs/09-troubleshooting.md](docs/09-troubleshooting.md) | “技能看不到 / 命令没输出 / hook 不执行”等 |
| [docs/10-test-prompt.md](docs/10-test-prompt.md) | 可直接粘贴的示例包端到端验收提示词 |
| [docs/11-gaps.md](docs/11-gaps.md) | 已知缺口、修复情况、自动化测试覆盖 |
| [docs/12-panel.md](docs/12-panel.md) | Web GUI 面板：入口、登记/删除弹窗、调用记录、数据协议、安全模型 |
| [docs/13-distribution.md](docs/13-distribution.md) | **发给别人装**：tarball/目录/Git/npm 四条路线、改名清单、验收与常见失败 |
| [SPEC.md](SPEC.md) | dspack 能力包格式规范 |
| [AGENTS.md](AGENTS.md) | 贡献约定：改了什么必须同步哪篇文档、测试与发版流程 |
| [GLOSSARY.md](GLOSSARY.md) | 术语表 |
| [CHANGELOG.md](CHANGELOG.md) | 每个版本改了什么 |

## 测试

```bash
npm test
```

测试用普通 Node + 假 Host 上下文运行，不需要启动 Harness。覆盖范围与新增用例的
写法见 [tests/README.md](tests/README.md)。

## 许可证

MIT，见 [LICENSE](LICENSE)。
