# 02 · Skills

## 加载模式

一个 dspack 在全局 skills 注册表里注册**一个 Provider**，名字固定为
`dspack:<packId>`。Provider 是惰性的：真正的目录扫描发生在每次 `list()`，
正文读取发生在每次 `get()`。所以 skill 文件的新增、修改、删除都会在**下一次
`agent/pre-step`** 被看到，不需要 rescan，也不需要重启。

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

## 发现规则

- 只扫 **一层**，不递归、不支持 glob：
  - `<skillsRoot>/<name>/SKILL.md`
  - `<skillsRoot>/<name>.md`
- `<skillsRoot>` 默认 `./skills`，可用 `com.deepseek.dsh/manifest.json` 的
  `capabilities.skills.paths` 覆盖（可多个）。
- 目录名/文件名必须是 kebab-case（`^[a-z0-9]+(?:-[a-z0-9]+)*$`）。
- frontmatter **必须**有 `name` 和 `description`；可选：
  - `disable-model-invocation: true`：不进入模型目录
  - `user-invocable: false`：不进入用户可调用集合
  - `metadata`：任意键值，原样带到 candidate
- `description` 同时是模型选择 skill 的依据：把“做什么”和“何时用”都写进去（DSH 的模型目录只渲染 `name` 和 `description`）。
- 正文是 frontmatter 之后的内容，`skill` 工具加载时返回。

## 支持的内容

```markdown
---
name: acme-triage
description: Triage a failing check into a root cause, a severity, and the next action. Use when a test, build, or review gate failed and the cause is not obvious.
---

# Triage
任意 Markdown 正文；`skill` 工具会把它作为 instructions 返回。
```

## 注册到 DSH 的细节

| 字段 | 值 | 作用 |
|---|---|---|
| `provider` | `dspack:<packId>` | candidate 的 `provider` 必须等于它，否则整批候选被丢弃 |
| `source` | `custom` | 目录里显示来源 |
| `rank` | `300` | 见下方优先级 |
| `resourceBase` | `{ kind: 'directory', path: <skill 目录> }` | 让技能里的相对路径可解析 |
| `locator` | `SKILL.md` 绝对路径 | `get()` 时用它现读 |

**层与优先级（0.2.1-rc.5 实机行为）**：

1. 注册在哪个 scope，就进入哪个层。本加载器在**全局层**注册。
2. 读取时合并“全局层 + 查看者 scope 链”，**同名时近层直接覆盖远层**，
   同层内才按 `rank` 升序决胜。
3. 所以：project(100/200) / runtime(250) / custom(300) / user(400/500) /
   bundled(600) 的次序只在**同一层**内有效。若某个用户 skill 由 preset 内的
   `dsh-skill-filesystem` 提供（它在 preset scope 层），它会在同名时覆盖
   dspack 的全局条目——这与 SPEC §5.1 的“同名后加载者不加载”是同一现象，
   只是判定的依据是层而不是加载顺序。

**目录（catalog）发布**：`dsh-tool-skill` 在 `agent/pre-step` 里取
`ctx.skills.snapshot({scope: agent})`，**只有 `complete: true` 才会把
`<available_skills>` 消息写进会话**（`if (!snapshot.complete) return decision`）。
这正是本实现返回 `complete: true` 的原因：

- 语义上它确实是完整的——同步扫一层目录，这次观测已经结束；
- 新鲜度靠“每次 list 都重扫”，不靠 `complete: false`；
- 若返回 `false`，catalog 永远不会更新，模型只能靠猜名字去调 `skill`，
  表现就是“skills 好像没加载”。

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
