# acme-review (sample dspack)

A complete, runnable dspack fixture that exercises every capability of the
loader. Register it with:

```text
/dspack add E:\work\dspack-loader\examples\acme-review
```

Replace the path with the absolute location of this folder on your machine.

The trust dialog lists everything below and asks which capabilities to grant.
Granting all six exercises the whole surface.

| Path | Capability |
|---|---|
| `plugin.json` | root manifest (Agent Plugins 1.0 shape) |
| `skills/acme-code-review/SKILL.md` | skill `acme-code-review` |
| `skills/acme-triage/SKILL.md` | skill `acme-triage` |
| `mcp.json` + `tools/echo-server.mjs` | stdio MCP server exposing `echo` and `word_count` |
| `com.deepseek.dsh/agents/reviewer.agent.md` | `expose: session` → Agent Preset `acme-review.reviewer` |
| `com.deepseek.dsh/agents/fixer.agent.md` | `expose: subagent` → only `dspack_delegate` |
| `com.deepseek.dsh/commands/review.md` | `/review` user command |
| `com.deepseek.dsh/hooks/hooks.json` | `tools/pre-execute` + `session/created` hooks |
| `com.deepseek.dsh/hooks/pre-tool.mjs` | denies shell commands containing `rm -rf` |
| `com.deepseek.dsh/manifest.json` | schema version, meta, `trustFiles` |

## What each capability looks like when loaded

| Capability | Observable result |
|---|---|
| skills | `acme-code-review` and `acme-triage` appear in the model's skill catalog and are loadable with the `skill` tool |
| MCP | tools `mcp__acme-review__echo__echo` and `mcp__acme-review__echo__word_count` |
| agents | `dspack_delegate` lists `acme-review/reviewer` (session) and `acme-review/fixer` (subagent); **both** are delegable |
| commands | `/review` in the `/` menu; renders `$ARGUMENTS` into a new user turn |
| hooks | a shell command containing `rm -rf` is denied with `destructive command blocked by acme-review` |

## End-to-end test prompt

The full, copy-paste acceptance prompt (every capability, expected outputs, human
slash-command steps, optional deep checks) lives in
[`docs/10-test-prompt.md`](../../docs/10-test-prompt.md).
A shorter version for a quick pass:

```text
请按顺序验证 dspack 示例包，逐项报告结果，不要修改任何文件：

1. 调用 dspack_list，报告包 id、status、granted 与 loaded 计数。
2. 调用 dspack_status，报告 acme-review 的 status、指纹是否一致、MCP server 列表、
   两个 agent 的 expose 与 tools。
3. 调用 skill 工具加载 acme-triage，确认返回的是 dspack 包内的正文（开头是 “# Triage”）。
4. 调用 mcp__acme-review__echo__echo，text 传 "hello dspack"；
   再调用 mcp__acme-review__echo__word_count，text 传 "one two three"。
5. 调用 dspack_delegate，agent 用 "acme-review/fixer"，prompt 写
   "只回复 FIXER_OK，不要调用任何工具"，报告返回的 subagentId。
6. 再调用一次 dspack_delegate，agent 用 "acme-review/reviewer"（它是 session 级别，
   但同样可被委派），prompt 写 "只回复 REVIEWER_OK，不要调用任何工具"。
7. 执行一个包含 rm -rf 的 shell 命令（例如 echo "rm -rf /tmp/demo"），
   确认被 hook 拒绝，并原样报告拒绝原因。
8. 最后汇总：哪些项通过、哪些项失败。
```

Then, from the composer (human commands):

```text
/dspack help
/dspack list
/dspack status acme-review
/dspack rescan acme-review
/review README.md
/dspack delegate acme-review/fixer 用一句话总结 README 的内容
```

Natural language also works for the read-only and delegation paths — the model owns the
tools and its `dspack_delegate` description lists every delegable agent:

```text
看看现在 dspack 都装了什么
看下 acme-review 的详情
重扫 acme-review
用 acme-review/fixer 检查 README 的拼写，只列出不修改
```

Adding, removing and granting trust have no model tool on purpose: use `/dspack add` and
`/dspack remove`.

## Notes

- `skills/**` is not part of the trust fingerprint: editing skill bodies needs no
  re-authorization.
- Editing anything under `com.deepseek.dsh/`, or `mcp.json`/`plugin.json`, changes
  the fingerprint: the next `dspack_rescan` reports `needs-review`, drops MCP and
  hooks, and keeps skills/agents/commands until `/dspack add` re-authorizes.
- The `reviewer` preset also appears as a session mode; the `fixer` agent never does.
