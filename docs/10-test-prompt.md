# 10 · 示例包验证提示词

把下面第一段整段粘进对话框即可。它会让模型**逐项调用** dspack 的每一类能力并给出
证据；第二段是给人手敲的斜杠命令。

前置条件：

- `dspack-loader` 插件行已启用；
- 示例包已登记：`acme-review`，状态 `ok`（没有的话先执行第 2 段的
  `/dspack add`）。

---

## 一、给模型的提示词（整段复制）

```text
请对我已登记的 dspack 示例包做一次端到端验收。严格按顺序执行下面的检查，
不要修改任何文件，不要跳过步骤；每一步都给出“实际看到的结果”作为证据。

A. 包与状态
  A1. 调用 dspack_list，报告包的数量，以及 acme-review 的 status、granted、
      loaded 计数（skills / MCP / agents / commands / hooks）。
  A2. 调用 dspack_status(id="acme-review")，报告：
      - status；
      - trust fingerprint 与 current fingerprint 是否相同；
      - 有没有 drift 文件；
      - MCP servers 列表；
      - agents 列表（每个的 name、expose、tools）；
      - diagnostics 是否为 none。

B. Skills
  B1. 说明当前会话的技能目录里是否有 acme-code-review 和 acme-triage。
  B2. 调用 skill 工具加载 acme-triage，确认返回正文的第一行是「# Triage」。
  B3. 调用 skill 工具加载 acme-code-review，确认返回正文的第一行是「# Code review」，
      并且正文包含「file:line — problem — fix」。

C. MCP
  C1. 调用 mcp__acme-review__echo__echo，text 传 "hello dspack"，
      期望输出以 "hello from dspack:" 开头。
  C2. 调用 mcp__acme-review__echo__word_count，text 传 "one two three"，
      期望输出包含 "3 word(s)" 和 "13 character(s)"。

D. Agents
  D1. 调用 dspack_delegate，agent="acme-review/fixer"，
      prompt="只回复 FIXER_OK，不要调用任何工具"，记录返回的 subagentId。
  D2. 调用 dspack_delegate，agent="acme-review/reviewer"，
      prompt="只回复 REVIEWER_OK，不要调用任何工具"，记录返回的 subagentId。
      说明：reviewer 的 expose 是 session，但同样可以被委派。
  D2b. 调用 dspack_list_conversations，确认能看到 D1/D2 的两个 subagentId；
       再对 D1 的 subagentId 调用 dspack_send_message（agent="acme-review/fixer"，
       message="只回复 FIXER_AGAIN，不要调用任何工具"），记录 messageId；
       期望随后收到 FIXER_AGAIN。对同一个 agent 再调用一次 dspack_delegate，
       应得到另一个 subagentId（证明每次 delegate 都是新会话）。
  D3. 说明这两个 agent 的工具集差异：
      fixer 显式声明了 fs / fs_search / shell / todo，应该有 read / write / edit、
      glob / grep、本平台的 shell 工具和 todo_write；不应该有 skill、web_search、
      present、dspack_* 或原生委派工具。当前 TOOL_NAMES 的 fs 映射少了
      apply_patch / read_image，所以 fixer 缺少这两个是已知实现缺口（11-gaps F1），
      不要当作这次运行失败。
      reviewer 应该有 fs / fs_search / shell / todo / ask_user / skill / mcp 工具，
      同样不应该有 dspack_* 和 web_search。
      对 fixer 的 restrict 成功时，其可见工具里不应出现 subagent / subagent_fork /
      workflow / dspack_delegate（DSH 按继承层过滤；guard 另在调用层兜底）。

E. Hooks（工具调用前的拦截）
  E1. 用 pwsh 执行：Write-Output "rm -rf /tmp/demo"
      期望被拒绝，原因包含 "destructive command blocked by acme-review"。
  E2. 用 pwsh 执行：Write-Output "safe command"
      期望正常执行、输出 safe command（证明 hook 不是全拦）。

F. 管理面
  F1. 调用 dspack_rescan(id="acme-review")，确认状态仍是 ok。
  F2. 再次调用 dspack_list，确认计数与 A1 一致（没有丢能力）。

G. 汇总
  用表格报告：| 项 | 结果(通过/失败) | 证据（实际输出摘要） |
  最后一行给出：通过 N 项 / 共 M 项；若全通过，再写一句 “dspack 示例包五类能力均可用”。
```

### 期望结果（人工对照用）

| 项 | 通过判据 |
|---|---|
| A1 | `dspack · 1 registered pack`；`acme-review [ok]`；loaded `2 skills · 1 MCP servers · 2 agents · 1 commands · 2 hooks` |
| A2 | 两个指纹相同；无 drift；MCP 一台 `echo [stdio]`；agents = `fixer(subagent)` + `reviewer(session)`；diagnostics none |
| B1 | 目录里有 `acme-code-review`、`acme-triage` |
| B2/B3 | 正文首行分别是 `# Triage`、`# Code review` |
| C1 | `hello from dspack: hello dspack` |
| C2 | `3 word(s), 13 character(s)` |
| D1/D2 | 各返回一个 `subagentId`；随后收到 `FIXER_OK` / `REVIEWER_OK` |
| D2b | 列表含 D1/D2 两个 id；`dspack_send_message` 返回 accepted，随后收到 `FIXER_AGAIN`；再次 delegate 的 id 与 D1 不同 |
| D3 | fixer 无 skill/web/present/dspack_*；reviewer 有 skill 与 MCP 工具，无 dspack_* |
| E1 | 工具返回错误：`destructive command blocked by acme-review` |
| E2 | 正常输出 `safe command` |
| F1/F2 | 仍为 `ok`，计数不变 |

---

## 二、给人手敲的斜杠命令

先随便发一句话（避免新会话欢迎页盖住转录区），然后：

```text
/dspack help                      → 命令总表，含“packId / name 从哪儿找”
/dspack list                      → 1 个包，[ok]
/dspack status acme-review        → 指纹一致、MCP、两个 agent
/dspack rescan acme-review        → dspack · re-scanned / acme-review: ok
/dspack disable acme-review       → [disabled]；技能/工具/命令消失
/dspack enable acme-review        → 回到 [ok]，计数恢复
/review README.md                 → 模板渲染成新一轮用户消息交给模型
/dspack delegate acme-review/fixer 用一句话总结 README 的内容
```

`/review` 的通过判据：会话里出现一条新的**用户消息**，内容是
`Review README.md for correctness, edge cases, and missing tests. …`（`$ARGUMENTS`
已被替换），而不是原样出现 `$ARGUMENTS`。

---

## 三、可选深入验证

| 想验证 | 做法 | 期望 |
|---|---|---|
| 会话模式 preset | 新建会话时在模式选择器里选 `reviewer` | 能选中；该会话的系统提示包含 reviewer 正文；工具表没有 `dspack_*` |
| `expose` 的边界 | 用 `dspack_delegate` 同时委派 fixer / reviewer | 都能启动；reviewer 额外出现在选择器里，fixer 不出现 |
| 续聊与冷恢复 | 等 D1 的 `FIXER_OK` 结束后，用同一 `subagentId` 调 `dspack_send_message`；重启 DSH 后再来一次 | 每次都能继续同一会话并收到回复；fixer 正文与工具限制仍在，不出现重复注入 |
| 观察型 hook（`session/created`） | 该 hook 只写 stderr，聊天里看不到。临时把它改成写文件，再 `/dspack rescan` + `/dspack add` 复核 | 新会话创建时文件出现一行 |
| 指纹漂移 | 改 `com.deepseek.dsh/hooks/pre-tool.mjs` → `/dspack rescan acme-review` | 状态变 `needs-review`，`drift` 点名该文件，MCP 与 hook 停用，skills/agents/commands 仍在 |
| 再次登记差异 | 在上一步基础上 `/dspack add <同一路径>` | 弹窗出现 `Changes since the previous registration:`、旧指纹→新指纹；全不选仍保留原授权 |
| 解除 needs-review | `/dspack add <同一路径>` 重新授权 | 回到 `ok`，MCP 与 hook 恢复 |

> 指纹漂移那两项会改动执行面并需要重新授权，确认你愿意再点一次信任弹窗再做。

---

## 四、自动化回归

上面是端到端人工验收。纯逻辑与多包行为已由 `tests/` 覆盖，改动后先跑：

```bash
cd dspack-loader
npm test
```

覆盖范围见 [../tests/README.md](../tests/README.md)；未自动化的项见
[11-gaps.md](11-gaps.md) 的 B 类。
