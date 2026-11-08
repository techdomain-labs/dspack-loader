# dspack

一个给 DeepSeek Harness（DSH）加载的能力包格式：公共子集按通用约定摆放，DSH 专属能力放在自己的命名空间里。本上下文只关心 DSH 如何解释 dspack，不关心其他 Agent 运行时如何解释它们。

## Language

**dspack**:
本项目与格式的名称；一个 dspack 是一个按本规范组织的目录（能力包）。
_Avoid_: 插件工程、plugin project、插件包

**包根**（Pack Root）:
dspack 目录的顶层，放根清单与公共子集。
_Avoid_: 工程根、项目根

**公共子集**（Common Subset）:
dspack 中跨 Harness 通用的部分：根清单、`skills/`、`mcp.json`。
_Avoid_: 通用部分、标准能力

**DSH 原生命名空间**（DSH-Native Namespace）:
dspack 里的 `com.deepseek.dsh/` 子树，承载公共子集无法表达的能力定义。
_Avoid_: DSH 扩展、自定义目录

**外部专属格式**（Foreign-Only Format）:
其他 Agent 运行时自有的目录与清单（如 Copilot、Claude、Codex 的专属位置），DSH 不解析、不修改、不回写。
_Avoid_: 兼容格式、第三方格式

**能力**（Capability）:
dspack 声明的一个可加载单元，由加载器接入 DSH 对应的注册点。
_Avoid_: 功能、特性、模块

**暴露级别**（Exposure）:
dspack 中一个 agent 对用户可见性的声明：作为可选会话模式，或只作为不可见的子代理。
_Avoid_: 可见性、公开性

**会话模式**（Session Mode）:
一种暴露级别，agent 作为可选预设出现在会话创建入口，用户可直接以它开始会话。
_Avoid_: 预设模式、公开模式

**子代理模式**（Subagent Mode）:
一种暴露级别，agent 不出现在任何用户选择器，只能被委派调用。
_Avoid_: 隐藏模式、内部模式

**dspack 加载器**（dspack Loader）:
安装在 DSH 里、负责发现与登记 dspack 并把其能力接入 DSH 的那个插件。
_Avoid_: 兼容层、适配器插件、管理器

**登记记录**（Registration Record）:
加载器自己持有的一条 dspack 记录，描述路径、启用状态、允许的能力与信任状态；它不属于 DSH 的 profile 组合。
_Avoid_: 安装记录、配置项

**启动对账**（Startup Reconciliation）:
DSH 启动时对全部登记记录做一次扫描与指纹比对，加载离线期间的改动或标记待复核；之后不常驻监听。
_Avoid_: 启动扫描、自动重载

**信任边界**（Trust Boundary）:
加载器被允许替某个 dspack 执行的宿主级动作的集合；它决定挂不挂，不提供隔离。
_Avoid_: 权限、沙箱、审批

**指纹**（Fingerprint）:
登记记录中对执行面声明的摘要，用于在声明变化时让信任失效。
_Avoid_: 哈希、校验和
