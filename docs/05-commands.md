# 05 · Commands

## 加载模式

包内每个 `com.deepseek.dsh/commands/<name>.md` 注册成**一条人类可用的斜杠命令**：

```js
ctx.commands.register({
  name, description,
  input: { hint },          // 可选，argument-hint
  handler(invocation) { ... },
})
```

命令只对用户可见：**不进工具表、模型不能调用**。执行时不会开启模型回合，除非
命令自己决定要唤醒 agent。

## 文件格式

```markdown
---
description: Review the current diff
argument-hint: "[path]"
---

Review $ARGUMENTS for correctness, edge cases, and missing tests.
Return findings as `file:line — problem — fix`.
```

| 字段 | 必填 | 规则 |
|---|---|---|
| 文件名 | 是 | `[a-z0-9_-]+`，同时是默认命令名 |
| `description` | 是 | `/` 菜单里的说明 |
| `argument-hint` | 否 | 输入提示 |
| `name` | 否 | 写了必须与文件名一致 |

## 占位符

| 写法 | 含义 |
|---|---|
| `$ARGUMENTS` | 整串原始输入 |
| `$1` … `$9` | 按空白切分后的第 n 个参数 |
| `$$` | 字面 `$` |
| 其它 `$x` | 原样保留 |

## 执行路径

```text
用户输入 /review src/app.ts
  → ctx.commands.execute(agent, line, attachments, signal)
  → 追加 command/run（日志事件，不包 turn）
  → handler(invocation)   ← invocation: { commandId, agent, rawInput, attachments, signal }
  → 渲染模板 → agent.followup(createUserMessage(text))   ← 排成新的一轮并唤醒 agent
  → 返回 { kind: 'success', text }
  → 追加 command/done
```

`agent.followup()` 使用 `next-turn` 目标并 `wake=true`：渲染后的正文作为普通
用户消息进入会话，模型在下一轮就像收到用户请求一样处理它。

## 加载器的 `/dspack*` 命令

除了包内命令，加载器自己注册一组管理命令（详见
[08-surface.md](08-surface.md)）：

```text
/dspack [list|status|rescan|enable|disable|add|remove|delegate|help]
/dspack-list   /dspack-status   /dspack-rescan
/dspack-enable /dspack-disable  /dspack-add
/dspack-remove /dspack-delegate
```

（命令用连字符；模型工具用下划线 `dspack_list` 等，两者不互为别名。）

## 注册到 DSH 的细节

| 项 | 说明 |
|---|---|
| 注册 | `ctx.commands.register(definition)`，返回 disposer |
| 归属 | 全局层（无 scope），所有会话可见 |
| 生效 | 立即；用户的 `/` 目录下一次刷新即可见 |
| 冲突 | 包内重名报错；跨包冲突时后来者不注册并记 `capability.conflict` |
| 卸载 | disposer → 目录消失 |

## 限制

- 不支持 `allowed-tools` / `model` / 脚本执行（v1）：要执行外部逻辑请写 hook。
- 同名命令跨包冲突时“后加载者不注册”，不会覆盖。
- 命令输出进入会话日志（`command/run` + `command/done`），是否可见取决于
  UI 的转录渲染时机，见 [08-surface.md](08-surface.md#输出可见性)。
