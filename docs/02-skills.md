# 02 · Skills

skill 是一份带 YAML frontmatter 的 Markdown 指令。dspack-loader 扫描包内的 skill
文件并注册为 DSH 的全局 skill provider；DSH 再通过模型目录、`skill` 工具和用户的
`/name` 入口使用它们。

## 文件格式

只扫描 `<skillsRoot>` 的顶层，支持两种形式：

```text
<skillsRoot>/
├── acme-triage/
│   └── SKILL.md          # 目录形式
└── acme-code-review.md   # 扁平形式
```

- `<skillsRoot>` 默认 `./skills`；可用 `com.deepseek.dsh/manifest.json` 的
  `capabilities.skills.paths` 声明多个根。
- 目录名 / 文件名与 frontmatter 的 `name` 都必须是 kebab-case
  （`^[a-z0-9]+(?:-[a-z0-9]+)*$`）。
- 不递归：不支持嵌套的 `**/SKILL.md`，也不支持 glob。

### frontmatter 字段

| 字段 | 必填 | 行为 |
|---|---|---|
| `name` | 是 | skill 名，kebab-case；模型和用户都用它定位 skill。 |
| `description` | 是 | 模型选择 skill 的依据。写清“做什么”和“何时用”；DSH 模型目录只渲染 `name` 和截断后的 `description`（默认上限 500 字符）。 |
| `disable-model-invocation` | 否 | 写 `true` 时 `modelInvocable: false`：不进入模型目录，`skill` 工具也拒绝加载；用户仍可 `/name` 调用。 |
| `user-invocable` | 否 | 写 `false` 时 `userInvocable: false`：不出现在用户 `/` 菜单，`/name` 也不注入；模型仍可用 `skill` 工具加载。 |

- 两个开关只认不加引号的 YAML 布尔值 `true` / `false`；省略时都默认可调用，
  两个都禁用时只能由受信的 `ctx.skills.get()` 读取。
- 加载器只读上表四个字段，其它 frontmatter 键一律忽略，不会进入 candidate。
- frontmatter 之后的内容是正文，`skill` 工具加载时原样返回。

### 示例

```markdown
---
name: acme-triage
description: Triage a failing check into a root cause, a severity, and the next action. Use when a test, build, or review gate failed and the cause is not obvious.
---

# Triage
任意 Markdown 正文。
```

## 调用方式

| 入口 | 前置条件 | 行为 |
|---|---|---|
| 模型目录 → `skill` 工具 | `disable-model-invocation` 未设为 `true` | 目录只展示 `name` + `description`；模型调用 `skill({ name })` 后返回正文。 |
| 用户输入 `/name` | `user-invocable` 未设为 `false` | DSH 把正文注入当前 step 的 instructions；用户原消息原样保留。 |

`description` 是模型判断是否加载 skill 的唯一文本。触发条件写进正文或单独的
frontmatter 字段不会进入模型目录，应直接写进 `description`。

DSH 的 skill 入口目前只接受名字：没有 `argument-hint`、参数提示，也不做
`$ARGUMENTS` 占位符替换。需要这些能力时请写 [commands](05-commands.md)，
不要给 skill 添加无效字段。

## 注册到 DSH

一个 dspack 注册**一个**全局 skill provider，名字固定为 `dspack:<packId>`。
provider 是惰性的：`list()` 每次重扫目录，`get()` 每次现读正文。所以新增、修改、
删除 skill 都会在**下一次 `agent/pre-step`** 生效，不需要 rescan 或重启。

```js
ctx.skills.registerProvider((control) => ({
  name: 'dspack:acme-review',
  async list() {
    return { candidates, complete: true }   // 每次重新扫目录
  },
  async get(candidate) {
    return { ...candidate, content }         // 每次重新读 SKILL.md 正文
  },
}))
```

每个 candidate 的字段：

| 字段 | 值 | 作用 |
|---|---|---|
| `provider` | `dspack:<packId>` | 必须等于 provider 名，否则整批候选被丢弃 |
| `source` | `custom` | 来源分类 |
| `rank` | `300` | 见下方优先级 |
| `path` | `SKILL.md` 绝对路径 | 供需要定位文件的消费方使用 |
| `resourceBase` | `{ kind: 'directory', path: <skill 文件所在目录> }` | 让正文里的相对路径可解析 |
| `locator` | `SKILL.md` 绝对路径 | `get()` 时用它现读正文 |

解析失败或包内同名时记 `skill.invalid`，不发布有问题的条目（包内同名保留第一个）。

### 层与优先级（0.2.1-rc.5 实机行为）

1. 注册在哪个 scope，就进入哪个层。本加载器在**全局层**注册。
2. 读取时合并“全局层 + 查看者 scope 链”，**同名时近层直接覆盖远层**，
   同层内才按 `rank` 升序决胜。
3. 所以 project(100/200) / runtime(250) / custom(300) / user(400/500) /
   bundled(600) 的次序只在**同一层**内有效。若某个用户 skill 由 preset 内的
   `dsh-skill-filesystem` 提供（它在 preset scope 层），它会在同名时覆盖
   dspack 的全局条目——这与 SPEC §5.1 的“同名后加载者不加载”是同一现象，
   只是判定的依据是层而不是加载顺序。

### 目录（catalog）发布

`dsh-tool-skill` 在 `agent/pre-step` 取 `ctx.skills.snapshot({ scope: agent })`，
把模型可调用的 skill 摘要写进会话的 `<available_skills>` 目录。

dspack 的 `list()` 每次同步扫完一层目录，这一次观测已经完整，所以返回
`complete: true`；新鲜度靠每次重扫，不靠故意返回 `complete: false` 触发重试。

## 跨包同名冲突

SPEC §5.1/§6.6 要求：同名 skill 在两个 dspack 中声明时，**后加载者的该 skill
不加载**，诊断点名双方。加载器按记录顺序处理包：

```text
alpha（先）声明 shared, alpha-only
beta （后）声明 shared, beta-only

→ alpha 发布 shared, alpha-only
→ beta  只发布 beta-only；dspack_status beta 出现：
   warning: capability.conflict: skill "shared" is already provided by
   pack alpha (E:/.../alpha); this pack's declaration is not loaded
```

要点：

- 判定只看**已加载、skills 已授权**的更早包；失败或禁用的包不占名字。
- 后加载包的 Provider 仍然注册，但 `list()`/`get()` 都过滤被遮蔽的名字，
  所以 catalog 里不会出现，直接拿旧 locator 也解析不到。
- 卸载先加载的包后，对后加载包执行 `rescan`，它的同名 skill 才会重新发布。
- 包内同名仍按原有规则：保留第一个并报 `skill.invalid`，不注册重复项。

## 生命周期

| 动作 | 结果 |
|---|---|
| 加载包 | 注册 Provider（`dspack:<packId>`） |
| 改 `SKILL.md` | 下一次 pre-step 生效；**不影响指纹**（skills 不属于执行面） |
| 新增/删除 skill | 同上 |
| `rescan` | 撤销并重新注册 Provider |
| 卸载包 | Provider disposer → 目录下一次 snapshot 时消失 |

## 限制

- 不支持 glob、不支持嵌套目录、不支持 per-agent 过滤（所有 agent 共享同一份合并目录）。
- dspack 之间的同名冲突按“先加载者胜”处理并给 `capability.conflict`；与
  **非 dspack** 的 provider 同名时仍由层/rank 决定，不会报 dspack 冲突。
- `skills/**` 不参与指纹，所以改 skills 不会触发 `needs-review`。
- 模型只有看到 catalog 里的名字才会用 `skill`；`disable-model-invocation: true`
  的技能仍然可以被用户直接调用。
- `skill` 工具只接受 `name`；`/name` 注入原样正文，没有参数提示与 `$ARGUMENTS`
  替换。需要带参数的用户入口请用 [commands](05-commands.md)。
