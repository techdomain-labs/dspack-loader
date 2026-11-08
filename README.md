# @local/dspack-loader

A DeepSeek Harness Host plugin that loads **dspack** capability packs — directory
bundles described by [`dspack/SPEC.md`](../dspack/SPEC.md) — and registers their
capabilities in the running Harness.

It is one plugin row (`dspack-loader`). Its own state lives in
`$DSH_HOME/dspack/registry.json`; it does not install anything into the DSH
profile and does not write to `dsh.profile.bundles`.

## Registered surface

| Kind | Name | Purpose |
|---|---|---|
| Tool | `dspack_list` | Registered packs, status, capability flags, diagnostics |
| Tool | `dspack_status` | One pack in detail, including fingerprint drift |
| Tool | `dspack_rescan` | Re-read one pack or every pack from disk |
| Tool | `dspack_delegate` | Run a dspack agent as a child session |
| Command | `/dspack-add <path>` | Inspect, ask for trust, register and load |
| Command | `/dspack-remove <packId>` | Confirm, unload and forget |
| Command | `/dspack-list` | Text listing |
| Command | `/dspack-rescan [packId]` | Text re-scan |

The model has no add/remove/trust entry point: trust can only be granted by a
human through the `/dspack-add` question.

## Capabilities

| Capability | Registration | Notes |
|---|---|---|
| skills | one `skills.registerProvider` per pack, `name = dspack:<packId>`, rank 300 | `list()` re-scans every time and reports `complete: false`; `get()` re-reads `SKILL.md` |
| MCP | one `dsh-mcp-client` Loader entry per server | `serverName = <packId>__<name>`; `sse` is reported and skipped; HTTP and stdio are authorized separately |
| agents | `expose: session` → Agent Preset `<packId>.<name>`; `expose: subagent` → nothing visible, injected on `agent/created` | the session preset is the standard composition minus delegation and plugin-manager rows |
| commands | `commands.register` | renders `$ARGUMENTS`/`$1`…`$9`/`$$` and appends a new user turn |
| hooks | event listeners + `subprocess.spawn` | `tools/pre-execute`, `tools/post-execute`, `tools/result`, `session/created`, `agent/created`, `agent/turn-stopping` |

Tool lists on agents use the abstract vocabulary of the specification (`fs`,
`fs_search`, `shell`, `jobs`, `schedule`, `skill`, `goal`, `todo`, `ask_user`,
`web`, `present`, `mcp`).

## Trust and reconciliation

- `$DSH_HOME/dspack/registry.json` holds one record per pack: path, enabled
  flag, authorized capabilities, and `trust.fingerprint` plus per-file digests.
- At startup every record is stat'ed, parsed and fingerprint-compared. A
  matching fingerprint loads everything authorized; a mismatch marks the pack
  `needs-review`, disables MCP and hooks, and still loads skills, agents and
  commands (the content surface).
- There is no file watcher: runtime edits take effect through `dspack_rescan`
  or `/dspack-rescan`.
- `/dspack-add` on an existing pack re-asks for capabilities and re-records the
  fingerprint, which is how a `needs-review` pack is cleared.
- A corrupt registry is moved to `registry.json.corrupt-<timestamp>` and the
  loader starts empty; the failure is reported by `dspack_list`.

## Configuration

The row config is optional:

```yaml
- id: dspack-loader
  name: '@local/dspack-loader'
  config:
    registryPath: 'E:/dsh/dspack/registry.json'   # default: $DSH_HOME/dspack/registry.json
    dshHome: 'C:/Users/me/.dsh'                   # default: $DSH_HOME, else ~/.dsh
```

## Implementation notes and deviations

- The plugin imports exactly one Harness package at runtime: `@deepseek-ai/dsh-mcp-client`,
  declared as a peer so a linked workspace install resolves it through the
  profile's module interception. Everything else goes through `ctx.skills`,
  `ctx.tools`, `ctx.commands`, `ctx.agentPresets`, `ctx.subagents`,
  `ctx.userQuestions` and `ctx.subprocess`.
- Each MCP server is a child plugin fiber: `ctx.plugin(McpClient, config)`,
  exactly as §7 specifies and the ACP adapter does. Mounting it as a Loader
  entry instead would leave an unmanaged entry behind and force a restart
  before the plugin could be toggled.
- A session preset with a declared `tools` list ends with a `dspack-gate` row
  that mounts this same package with `{ gate: { allow } }`. That instance only
  restricts inherited tools, so a declared tool list is honoured without
  hiding the preset's own tool rows. Its deny set is recomputed on
  `tools/change`, because global tools registered after preset activation
  (this loader's own `dspack_*` surface, other packs' MCP tools) would
  otherwise leak in.
- `expose: subagent` children inherit the parent composition; the loader
  reserves the child id, then on `agent/created` adds the agent body as a
  prompt section and restricts inherited tools to the resolved allow list. A
  restriction never filters a scope's own layer, and this Harness installs the
  delegation tools into each agent's own layer — so the child additionally gets
  a `tools.guard` that denies `subagent`, `subagent_fork`, `workflow` and
  `dspack_delegate`.
- Hook `session/created` has no start-source fact in this Harness version, so
  that envelope carries no `source`; `agent/created` does.
- `agent/turn-stopping` carries `turn` only (no `step`).
- Hook commands run through `ctx.subprocess.spawn` with `pwsh -NoProfile
  -NonInteractive -Command <command>` on Windows and `bash -c <command>`
  elsewhere. A Desktop launch often has no `pwsh` on PATH, so the loader
  resolves the executable the way `dsh-tool-pwsh` does (PowerShell 7 install,
  PATH entry, then Windows PowerShell 5.1) before spawning.
- Skills/agents/commands on a `needs-review` pack still load, matching §6.4 of
  the specification.
- The fingerprint covers `plugin.json`, `mcp.json`, `com.deepseek.dsh/manifest.json`,
  every file under `com.deepseek.dsh/`, and `manifest.trustFiles` — never
  `skills/`, so editing skill bodies does not invalidate trust.
