# 07 · 信任、登记记录与启动对账

## 登记记录

唯一持久状态：`$DSH_HOME/dspack/registry.json`（可用行配置
`config.registryPath` / `config.dshHome` 覆盖）。

```json
{
  "version": 1,
  "packs": [
    {
      "id": "acme-review",
      "name": "Acme Review",
      "path": "E:/work/plugins/acme-review",
      "enabled": true,
      "capabilities": {
        "skills": true,
        "agents": true,
        "mcp-http": true,
        "mcp-stdio": false,
        "commands": false,
        "hooks": false
      },
      "trust": {
        "fingerprint": "sha256:…",
        "files": { "plugin.json": "…", "com.deepseek.dsh/hooks/pre-tool.mjs": "…" },
        "grantedAt": "2026-11-08T09:00:36.740Z",
        "grantedBy": "user"
      }
    }
  ]
}
```

- `path` 必须是绝对路径（写盘时统一成正斜杠形式）。
- `enabled: false` 由 `/dspack disable` 写入；它卸载全部能力但保留记录、授权与
  指纹，`/dspack enable` 按同一份记录重新加载。也可以手改后重启。
- `trust.files` 是逐文件摘要，用来在漂移时**点名是哪个文件**变了
  （SPEC 只要求总指纹；这是加载器的扩展字段）。
- 写入是原子的：同目录临时文件 + `rename`。
- 文件损坏：备份成 `registry.json.corrupt-<ts>`，从空表启动，诊断在
  `dspack_list` 输出里可见。JSON 解析失败与结构不对都会走同一备份路径。

## 指纹

输入集合（按 SPEC §6.4）：

```text
plugin.json
mcp.json（或其 manifest 覆盖路径）
com.deepseek.dsh/manifest.json
com.deepseek.dsh/** 下所有文件
manifest.trustFiles 列出的文件
```

算法：按相对路径排序，逐文件 `sha256(路径 + "\0" + 内容)`，再对结果串做一次
sha256，记作 `sha256:<hex>`；缺失文件用固定占位符参与计算。

**`skills/**` 不在指纹里**：技能正文属于内容面，改它不该让执行面失效。

## 信任流程（`/dspack add <path>`）

```text
1. 解析绝对路径 → realpath 后必须存在且是目录（短路径/junction 与记录可比）
2. 读 plugin.json → 缺 name 拒绝
3. 读 com.deepseek.dsh/manifest.json → schemaVersion 不支持拒绝
4. 扫描全部能力，生成“将要发生什么”：
     包 id / 名称 / 路径 / 指纹
     skills 列表
     MCP server 列表（含**完整命令行**或 URL）
     agents 列表与暴露级别
     commands 列表
     hooks 事件与**完整命令**
     再次登记时，额外对比上次声明快照生成差异
5. ctx.userQuestions.ask(多选：skills / agents / mcp-http / mcp-stdio / commands / hooks)
      · 只有根 agent 能发起；无回答者/被取消 → 拒绝登记
      · 首次登记全不选 → 默认集合：skills, agents, mcp-http
      · 再次登记全不选 → 保留原授权
6. 写记录 → 加载 → 返回状态
```

对已登记的包再次 `/dspack add` 走同一流程：展示当前信息、重新收集授权、更新
指纹——这就是解除 `needs-review` 的唯一方式。从 0.2.0 起，弹窗还会展示差异：

```text
Changes since the previous registration:
  fingerprint: sha256:2aa4… -> sha256:9f10…
  + skills: acme-security
  - commands: /legacy-review
  + MCP servers: audit [streamable-http]
```

- 对比的是**上次成功解析时的声明快照**，不是磁盘当前内容，所以能看出这次改了什么。
- 指纹未变且能力列表无增删时明确写
  `no changes (same capabilities and fingerprint)`。
- 上一次状态读不出来（包 missing/failed）时写
  `the previous pack state could not be read`，并把当前声明全部视为新增。
- 弹窗还会列出 `Currently granted:`。**空选择 = 保留原授权**（旧版会退回默认
  集合，等于静默收回 commands/hooks，已修复）。
- 授权提交后，结果里多一行 `grants changed: +commands -hooks`（有变化时）。

> 实现细节：信任问题**不绑定**命令提交的 `signal`。命令的提交事务在 handler
> 返回时就结束，绑上去会导致弹窗刚打开就被 abort（表现为
> `command/done: error "This operation was aborted"`）。

## 包 id 冲突

`plugin.json.name` 规范化后的 id 已被另一个路径占用时：

- 新包 id 追加 `-<path sha256 前4位>`；
- 记录一条 `pack.id-conflict` warning，message 同时给出原 id、新 id 和占用者路径；
- 包照常加载，不需要人工处理；`/dspack list` 与 `dspack_status` 都能看到。

> `/dspack-add` 的路径比较与解析都先做 realpath：Windows 8.3 短路径或
> junction 指向同一目录时，不会被当成新包重复登记。

## 兼容性与升级

`package.json` 声明 `engines.dsh: "^0.2.1-rc.5"`。DSH 的插件兼容性检查在
**安装/激活前**读取它；不满足时给出 `engines.dsh` 未满足的诊断并拒绝激活，
不会等到运行期才报错。升级步骤：

```text
1. 替换 dspack-loader 插件目录（或安装新版本）
2. 禁用/启用该插件行，或重启 DSH
3. /dspack list
   - [ok]                    → 完成
   - [needs-review]          → /dspack add <原路径> 重新授权
   - [failed]/[missing]      → 看 diagnostics 与 docs/09-troubleshooting.md
```

## 启动对账

DSH 启动时对每条记录做一次：

```text
stat(path)
  ├─ 不存在 → status = missing（诊断 path.missing）
  └─ 存在
      ├─ enabled=false → status = disabled
      ├─ parse 失败 → status = failed（诊断 manifest.*）
      ├─ 指纹一致 → status = ok，加载全部已授权能力
      └─ 指纹不一致 → status = needs-review
            · drift = 与记录逐文件比对出的差异文件
            · 仍加载 skills / agents / commands（内容面）
            · 不加载 MCP 与 hooks（执行面）
```

之后不常驻监听。运行期改动靠 `rescan`。

## 状态与诊断码

| 状态 | 含义 |
|---|---|
| `ok` | 全部授权能力已加载 |
| `partial` | 部分能力失败或跳过（有 error 诊断） |
| `needs-review` | 指纹不符，执行类能力停用 |
| `failed` | 解析/加载整体失败 |
| `missing` | 路径不存在 |
| `disabled` | 记录中 `enabled: false`（`/dspack disable` 或手改） |

诊断码：`pack.id-conflict`、`manifest.unsupported-version`、`manifest.invalid`、
`capability.invalid`、`capability.unsupported`、`capability.conflict`、
`trust.needs-review`、`path.missing`、`mcp.transport-unsupported`、
`hook.invalid`、`agent.invalid`、`command.invalid`、`skill.invalid`、
`registry.invalid`、`pack.disabled`（info，仅表示已主动禁用）。

## 命名与冲突

| 对象 | 规则 |
|---|---|
| `packId` | `plugin.json.name` 小写 → 非 `[a-z0-9-]` 变 `-` → 折叠 → 去首尾；冲突时追加 `-<path sha256 前4>`，并记 `pack.id-conflict` |
| skill | Provider `dspack:<packId>`；dspack 之间同名：先加载者胜，后者不发布并记 `capability.conflict`；包内重名报 `skill.invalid` |
| MCP | `serverName = <packId>__<name>`，`[A-Za-z0-9_-]{1,32}`，超长截断加 hash |
| agent | preset id `<packId>.<name>`；包内重名报错 |
| command | 包内重名报错；跨包冲突后者不注册（`capability.conflict`） |
| 工具 | `dspack_*` 固定 |

## `meta.icon`

`com.deepseek.dsh/manifest.json` 的 `meta.icon` 是展示字段（SPEC §4），不影响
加载。加载器在解析时：

- 在包根内解析并记录绝对路径与是否存在；
- 越界（`../`、绝对路径）记 `capability.invalid` warning，`path` 留空；
- 声明了但文件不存在记 `manifest.invalid` warning；
- `dspack_list` / `dspack_status` / `/dspack-list` / `/dspack-status` 与
  `/dspack-add` 预览显示 `icon: <path> (present|missing)`。

当前没有设置页，所以 icon 只以文本路径展示，不渲染图片。

## 安全边界（重复一遍）

- 加载器是 **host 代码**：读任意路径、起子进程，不受工作区沙箱限制。
- 执行面只有两个：**MCP（http/stdio）** 与 **hooks**；默认 stdio 与 hooks 关闭。
- 子进程环境先清洗再显式注入，不隐式继承秘密。
- 所有能力路径、hook `cwd`、`trustFiles` 都要 realpath 后仍在包根内。
- 模型侧没有 add/remove/授权入口：信任只能由人确认。
- 不提供沙箱；需要隔离时用 HTTP MCP + 容器/独立用户。
