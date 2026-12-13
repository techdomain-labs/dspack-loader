# @techdomain-ai/dspack-loader

> 中文版：[README.zh.md](README.zh.md)

[![test](https://github.com/techdomain-labs/dspack-loader/actions/workflows/test.yml/badge.svg)](https://github.com/techdomain-labs/dspack-loader/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Load **dspack** capability packs into DeepSeek Harness. A pack is a directory
with a `plugin.json` plus any of `skills/`, `mcp.json`, and
`com.deepseek.dsh/` (agents, commands, hooks). Registering one makes those
capabilities available in chat, with no profile reinstall and no restart.

- **What it is:** one Host plugin row, `dspack-loader`.
- **What it is not:** it does not copy anything into the DSH profile. Its own
  state is `$DSH_HOME/dspack/registry.json`.
- **Who can change trust:** only you. The model has read/delegate tools, not
  add/remove/authorize.
- **In the Web GUI:** a **dspack-loader** row in the left sidebar (next to the
  schedule and SSH views) opens a panel that lists every registered pack —
  status, path, grants, loaded counts, diagnostics — and runs **details /
  rescan / enable / disable / add / remove** on it. Adding opens a two-step
  dialog (check the directory, tick the capabilities), removing asks for
  confirmation, and each call's result lands in its own framed record in the
  call log. See [docs/12-panel.md](docs/12-panel.md).

## Install

### What you need

| Requirement | Notes |
|---|---|
| DeepSeek Harness | `0.3.0-rc.1` or newer — declared as `engines.dsh: ^0.3.0-rc.1`; DSH refuses the row on an incompatible version instead of failing at runtime |
| Git install only | `git` on `PATH` and network access to the repository host |
| Node.js | not required separately: the plugin runs on the Node DSH ships. 22.8+ is only the test-runner floor |
| OS | Windows or POSIX. Hook commands run through `pwsh` on Windows and `bash -c` elsewhere |

There is **no build step**: `lib/client.js` is a prebuilt browser module, so a
Git install needs no `prepare` script and no pnpm build approval.

### From GitHub (recommended)

Always pin a release tag — `#Develop` is whatever HEAD happens to be, and cannot be
reproduced.

```text
# Desktop — Plugins → Add plugin, paste:
github:techdomain-labs/dspack-loader#v0.4.1

# From a terminal (web / headless / sdk profiles):
dsh plugin add github:techdomain-labs/dspack-loader#v0.4.1
# when it is not the default profile: dsh plugin --profile <name> add …
```

`dsh plugin add` accepts the same specs the Desktop dialog does: a Git address
(`github:owner/repo#ref`, `git+https://…#ref`, `https://github.com/owner/repo#ref`),
an absolute local directory, a `*.tgz`, or a registry name.

**Restart DSH afterwards**, then refresh the page: the Host half loads at
startup. Success looks like three things:

```text
1. Plugins page            → the row `dspack-loader` exists and is enabled
2. Left sidebar            → a `dspack-loader` entry next to schedule / SSH
3. In a session            → /dspack help returns the command reference
```

`/dspack list` printing `dspack · 0 registered packs` is the expected first
result: the loader is the shell, not a pack. Register one in
[Quick start](#quick-start).

### Other routes

| You have | Point the same dialog / `dsh plugin add` at |
|---|---|
| a checkout on disk | its **absolute** directory (`dsh plugin add E:\path\dspack-loader`) |
| a tarball from `npm pack` | the absolute `*.tgz` path |
| a published package | `@techdomain-ai/dspack-loader@0.4.1` |

A linked directory is live-edited in place, so it cannot be moved afterwards; a
tarball or npm install is a copy. See
[docs/13-distribution.md](docs/13-distribution.md) for every route, the release
checklist and the failure table.

> **Trust:** the loader runs inside the Host process and may start MCP servers
> and hook subprocesses. Install it from a source you trust, and prefer a pinned
> tag over a branch.

If the install does not show up:

| Symptom | Cause | Fix |
|---|---|---|
| no `dspack-loader` row on the Plugins page | the Host half loads at startup only | restart DSH, then refresh the page |
| install refused with `incompatible-version` | DSH older than `^0.3.0-rc.1` | upgrade DSH, or use the exact-version exemption in [docs/13-distribution.md](docs/13-distribution.md) |
| the Git install times out | no `git`, or the host is unreachable | install Git, or use the release tarball instead |
| `/dspack list` stays empty | the loader is installed, no pack is registered yet | `/dspack add <absolute pack path>` |

## Quick start

```text
1. Register a pack (absolute path):
   /dspack add E:\work\packs\acme-review

   A dialog lists the skills, MCP servers, agents, commands and hooks that
   would load, and asks which capabilities to grant.

2. See what is loaded:
   /dspack list
   /dspack status acme-review

3. Use it:
   "use acme-triage to explain this test failure"        ← skill
   "call the acme-review echo tool with hello"          ← MCP tool
   "let acme-review/fixer fix the README"               ← agent (child session)
   /review src/app.ts                                   ← command from the pack
```

No pack handy? [`examples/acme-review`](examples/acme-review/README.md) is a
complete working example.

## Commands

Everything is reachable through `/dspack`; the short forms are conveniences.
Commands use **hyphens**; the model's tools use **underscores**.

| Command | What it does |
|---|---|
| `/dspack` or `/dspack list` | Registered packs, status, grants, loaded counts, diagnostics |
| `/dspack status <packId>` | One pack: trust fingerprint, drift, skills, MCP servers, agents, commands, hooks, diagnostics |
| `/dspack add <absolute path>` | Inspect → trust dialog → register and load (re-add to re-authorize) |
| `/dspack rescan [packId]` | Re-read one pack, or all packs, from disk |
| `/dspack enable <packId>` | Load a disabled pack again; grants and fingerprint are kept |
| `/dspack disable <packId>` | Unload every capability but keep the record and grants |
| `/dspack remove <packId>` | Confirm, unload and delete the record |
| `/dspack delegate <packId>/<name> <prompt>` | Run a pack agent as a child session from the composer |
| `/dspack help` | The same reference inside the session |

Short forms: `/dspack-list`, `/dspack-status`, `/dspack-add`, `/dspack-rescan`,
`/dspack-enable`, `/dspack-disable`, `/dspack-remove`, `/dspack-delegate`.

Finding the two placeholders:

```text
/dspack list                → acme-review          ← <packId>
/dspack status acme-review  → agents:
                                - fixer (subagent)  ← <name>; full ref acme-review/fixer
                                - reviewer (session)
```

Both kinds of agent can be delegated; `expose: session` additionally lets you
pick that agent as the session mode for a new conversation.

## What a pack can add

| Pack directory | You get | How to use |
|---|---|---|
| `skills/<name>/SKILL.md` | Skills in the profile-wide catalog | Ask the model, or let it pick the skill |
| `mcp.json` | MCP tools named `mcp__<packId>__<server>__<tool>` | Ask the model to call the tool |
| `com.deepseek.dsh/agents/*.agent.md` | Session modes and/or delegable agents | Pick a mode, or `dspack_delegate` / `/dspack delegate` |
| `com.deepseek.dsh/commands/*.md` | Slash commands such as `/review` | Type the command |
| `com.deepseek.dsh/hooks/hooks.json` | Tool and session hooks (subprocesses) | Automatic on the declared events |

MCP over stdio and hooks are powerful, so they are **off by default** in the
trust dialog. HTTP MCP is on by default; skills and agents are too.

## Everyday workflows

### Use the pack from chat

The model sees `dspack_list`, `dspack_status`, `dspack_rescan` and (when agents
exist) `dspack_delegate`. Say what you want; it can inspect and delegate:

```text
"what dspack packs are loaded?"                 → dspack_list
"show me acme-review's status"                  → dspack_status
"rescan acme-review"                            → dspack_rescan
"have acme-review/fixer check README spelling"  → dspack_delegate
```

### Update a pack

| You changed | Do this |
|---|---|
| Skill bodies under `skills/**` | Nothing: the catalog is re-read on the next model step |
| `mcp.json`, agents, commands, hooks, manifest | `/dspack rescan <packId>` |
| Anything in the trust fingerprint | `/dspack add <same path>` to review the diff and re-authorize |

Changing an execution file (MCP config, hooks, agents, commands, manifest) makes
the pack `needs-review`: its MCP servers and hooks stay unloaded until you
re-authorize it with `/dspack add`. Skills, agents and commands that are already
authorized keep working meanwhile.

### Temporarily turn a pack off

```text
/dspack disable acme-review     → unloads everything, keeps the record and grants
/dspack enable acme-review      → loads it again
/dspack remove acme-review      → unloads and deletes the record
```

`disable` is for "not right now". `remove` is for "forget this pack".

### See why something did not load

```text
/dspack status acme-review
```

The diagnostics at the bottom name the code and the file, for example
`capability.conflict` (a later pack declared the same skill or command),
`trust.needs-review` (fingerprint drift), `pack.id-conflict`, `hook.invalid`,
`mcp.transport-unsupported`. `dspack_list` shows the same codes to the model.

## Configuration

The plugin row works with no configuration. To move the registry:

```yaml
- id: dspack-loader
  name: '@techdomain-ai/dspack-loader'
  config:
    registryPath: 'E:/dsh/dspack/registry.json'   # default: $DSH_HOME/dspack/registry.json
    dshHome: 'C:/Users/me/.dsh'                   # default: $DSH_HOME, else ~/.dsh
```

## Requirements

- DeepSeek Harness `^0.3.0-rc.1` (declared as `engines.dsh`; DSH refuses to
  activate the row on an incompatible version instead of failing at runtime).
  The range must spell the prerelease out: `^0.3.0` rejects `0.3.0-rc.1`.
- **Which DSH release a build targets** is written in two places in
  `package.json`:
  - `engines.dsh` is the **enforced** SemVer range (what DSH actually checks);
  - `version` carries a `+dsh<version>` build tag naming the release this build
    was verified against, e.g. `0.4.2+dsh0.3.0-rc.1`. SemVer build metadata does
    not affect ordering, so `0.4.2` and `0.4.2+dsh0.3.0-rc.1` are the same
    version — the suffix is a human hint, `engines.dsh` is the rule.
- Node.js 22.8 or newer (for the test runner flags).
- Git and network access to the repository host, only when installing from a
  Git address.
- Windows or a POSIX host. Hook commands run through `pwsh` on Windows and
  `bash -c` elsewhere.

### Upgrade and uninstall

| Installed as | Upgrade | Uninstall |
|---|---|---|
| Git tag | install the new tag (`github:techdomain-labs/dspack-loader#vX.Y.Z`), restart DSH | remove the row on the **Plugins** page; for a CLI profile also drop the entry from `dsh.profile.bundles` |
| Linked directory | edit the directory, restart DSH or toggle the row | remove the row; the directory stays |
| Tarball / npm | uninstall, then install the new version | remove the row |

Upgrading the loader never clears `$DSH_HOME/dspack/registry.json`: registered
packs stay, and those whose fingerprint did not change stay `ok`. A pack whose
fingerprint changed (or that a new loader version computes differently) shows
`needs-review` until `/dspack add <path>` re-authorizes it — the record and its
grants are kept, nothing is lost.

## Documentation

| Doc | Contents |
|---|---|
| [docs/README.md](docs/README.md) | Documentation index and one-minute model |
| [docs/01-architecture.md](docs/01-architecture.md) | Where the loader sits, lifecycle, registration points |
| [docs/02-skills.md](docs/02-skills.md) · [03-mcp.md](docs/03-mcp.md) · [04-agents.md](docs/04-agents.md) · [05-commands.md](docs/05-commands.md) · [06-hooks.md](docs/06-hooks.md) | One capability per document |
| [docs/07-trust-and-registry.md](docs/07-trust-and-registry.md) | Records, fingerprints, reconciliation, `needs-review`, upgrade steps |
| [docs/08-surface.md](docs/08-surface.md) | Every command and tool, worked examples, output visibility |
| [docs/09-troubleshooting.md](docs/09-troubleshooting.md) | “I cannot see the skill / the command / my hook” and similar |
| [docs/10-test-prompt.md](docs/10-test-prompt.md) | Copy-paste end-to-end acceptance prompt for the sample pack |
| [docs/11-gaps.md](docs/11-gaps.md) | Known gaps, fixes, and what is covered by automated tests |
| [docs/12-panel.md](docs/12-panel.md) | Web GUI panel: entry, register/remove dialogs, call log, routes, security model |
| [docs/13-distribution.md](docs/13-distribution.md) | **Handing it to someone else**: GitHub/directory/tarball/npm routes, rename checklist, acceptance |
| [SPEC.md](SPEC.md) | The dspack pack format |
| [AGENTS.md](AGENTS.md) | Contributor rules: which docs each change must update, test and release flow |
| [GLOSSARY.md](GLOSSARY.md) | Terminology |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |

## Tests

```bash
npm test
```

The suite runs under plain Node with a fake host context; it does not need a
running Harness. See [tests/README.md](tests/README.md) for coverage and how to
add a case.

## License

MIT — see [LICENSE](LICENSE).
