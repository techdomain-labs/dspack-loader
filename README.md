<h1 align="center">@techdomain-ai/dspack-loader</h1>

<p align="center"><strong>Plugin pack loader for DeepSeek Harness</strong></p>

<p align="center">
  <strong>English</strong> · <a href="README.zh.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/techdomain-labs/dspack-loader/actions/workflows/test.yml"><img src="https://github.com/techdomain-labs/dspack-loader/actions/workflows/test.yml/badge.svg" alt="test"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="license: MIT"></a>
</p>

`@techdomain-ai/dspack-loader` brings a Claude Code- and Codex-style plugin experience to DeepSeek Harness (DSH): package reusable capabilities as independent plugin packs, then register a pack to use its skills, MCP tools, agents, commands, and hooks in a session, with no DSH profile reinstall and no restart. The public pack format follows the [Agent Plugins 1.0 specification](https://agent-plugins.org/specification?spm=5176.28103460.0.0.42262988y3vWNz): `plugin.json` at the pack root and `skills/` and `mcp.json` in their standard locations, while DSH-specific capabilities live under `com.deepseek.dsh/`.

> **The loader and a plugin pack are different things.** `dspack-loader` is the loader installed in DSH (it is itself a DSH plugin); a dspack is a capability pack registered with it. The loader does not copy a pack into the profile; registration records live in `$DSH_HOME/dspack/registry.json`. "Claude Code- and Codex-style" describes how plugins are loaded and used: this loader does not parse either client's proprietary plugin format.

## Install

**Current release:** `v0.4.3` (package version `0.4.3+dsh0.3.0-rc.1`)<br>
**Supported DSH:** `engines.dsh: ^0.3.0-rc.1`, i.e. `>=0.3.0-rc.1 <0.4.0`. This release was verified against DSH `0.3.0-rc.1`. The `+dsh0.3.0-rc.1` suffix is build metadata; DSH decides whether to enable the plugin from `engines.dsh`, and rejects it when the range is not satisfied.

### Install from GitHub (recommended)

In Desktop, open **Plugins → Add plugin** and enter:

```text
github:techdomain-labs/dspack-loader#v0.4.3
```

For web / headless / sdk profiles from a terminal, use:

```text
dsh plugin add github:techdomain-labs/dspack-loader#v0.4.3

# when it is not the default profile:
dsh plugin --profile <name> add github:techdomain-labs/dspack-loader#v0.4.3
```

Pin a release tag rather than the moving `#Develop` branch. **Restart DSH and refresh the page after installing**, because the Host half loads at startup. You can then check that:

1. the Plugins page shows `dspack-loader` enabled;
2. in the Web GUI, the left sidebar has a `dspack-loader` panel entry;
3. `/dspack help` in a session returns the command reference.

At this point `/dspack list` reporting `0 registered packs` is expected: the loader is only the entry point; no plugin pack has been registered yet. Continue with the next section.

Before installing, also note:

- Installing from a Git address needs `git` on `PATH` and network access to the repository host.
- No separate Node.js install or build step is needed: the plugin runs on the Node bundled with DSH, and its browser part ships prebuilt.
- Windows and POSIX are supported. Hooks inside a plugin pack run through `pwsh` on Windows and `bash -c` elsewhere; the matching shell is needed only when you use hooks.
- `dsh plugin add` also accepts an absolute local directory, a `.tgz`, a registry package name, and other sources. See the [distribution guide](docs/13-distribution.md) for the tradeoffs and troubleshooting.

## Quick start

The repository includes a complete, runnable example pack: [`examples/acme-review`](examples/acme-review/README.md). First get the repository, for example:

```text
git clone https://github.com/techdomain-labs/dspack-loader.git E:/packs/dspack-loader
```

Then register the example **from the DSH session composer**, replacing the path with the absolute location on your machine:

```text
/dspack add E:/packs/dspack-loader/examples/acme-review
```

The trust dialog first shows the capabilities that would load and the MCP and hook commands that would run. Grant only what you need; to exercise the whole example, grant all six capability types. By default, skills, agents, and HTTP MCP are selected, while **stdio MCP, commands, and hooks are not selected**.

After granting, check the pack:

```text
/dspack list
/dspack status acme-review
```

Now try the kinds of capabilities the example provides:

```text
Use acme-triage to explain this test failure.
Call the acme-review echo tool with the text "hello".
Have acme-review/fixer check README.md for spelling mistakes; list issues only.
/review README.md
```

The first three are messages to the model; the last is a pack command that you type yourself. If you do not know a pack id or command, run `/dspack list` or `/dspack help` first.

## Add your own plugin pack

A dspack is simply a directory containing `plugin.json`. The fastest start is to copy [`examples/acme-review`](examples/acme-review/README.md) to `E:/packs/my-pack`, keep what you need, and change it. You can also start from this minimal layout:

```text
my-pack/
├── plugin.json                         # required: Agent Plugins 1.0 root manifest
├── skills/
│   └── my-skill/SKILL.md
├── mcp.json                            # optional: MCP servers
└── com.deepseek.dsh/                   # optional: DSH-specific capabilities
    ├── manifest.json
    ├── agents/
    ├── commands/
    └── hooks/hooks.json
```

At minimum, `plugin.json` identifies the specification and the pack name:

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "my-pack",
  "version": "1.0.0",
  "description": "My DeepSeek Harness plugin pack"
}
```

Use lowercase letters, digits, and hyphens in `name`, and keep it unique; it is normalized into the pack id. Each capability type goes in a fixed location:

| Capability | File location |
|---|---|
| Skills | `skills/<name>/SKILL.md` |
| MCP servers | `mcp.json` at the pack root |
| Agents | `com.deepseek.dsh/agents/<name>.agent.md` |
| Commands | `com.deepseek.dsh/commands/<name>.md` |
| Hooks | `com.deepseek.dsh/hooks/hooks.json` |

`com.deepseek.dsh/manifest.json` is optional; it can declare extension capability paths, display metadata, and additional trust files. For the complete fields, template syntax, and event protocol, see [SPEC.md](SPEC.md) and the topic documents listed below.

Once your pack is ready, enter this in DSH:

```text
/dspack add E:/packs/my-pack
```

Review what the trust dialog will load and which commands will run, then select the capabilities you want to grant. **Only you can register, re-authorize, or remove a pack**; the model has no tools for those actions.

After editing the pack:

| What changed | What to do |
|---|---|
| Only the content under `skills/**` | Nothing: the next model step re-reads it |
| `plugin.json`, `mcp.json`, agents, commands, hooks, or other execution-surface files | Run `/dspack rescan <packId>`; a fingerprint change makes the pack `needs-review`, so run `/dspack add <same path>` again to review the diff and re-authorize |
| You want to pause the pack | `/dspack disable <packId>` keeps the record and grants; `/dspack enable <packId>` loads it again |
| You want to forget the pack completely | `/dspack remove <packId>` unloads it and deletes its registration record |

While a pack is `needs-review`, its MCP servers and hooks stay unloaded; its already-authorized skills, agents, and commands keep working until you review the changes.

> **Trust boundary:** the loader runs inside the DSH Host process, and a pack can configure MCP subprocesses and hook commands. Register only sources you trust, and inspect the actual commands in the dialog before granting access. The loader does not provide a sandbox.

## Commands

Type these directly in the session composer:

| Command | What it does |
|---|---|
| `/dspack` or `/dspack list` | List registered packs with status, grants, loaded counts, and diagnostics |
| `/dspack status <packId>` | Show one pack's fingerprint, drifted files, five capability types, and diagnostics |
| `/dspack add <absolute path>` | Inspect the directory, show the trust dialog, then register and load it; run it again on an existing pack to review and re-authorize it |
| `/dspack rescan [packId]` | Re-read one pack from disk, or all packs when `packId` is omitted |
| `/dspack enable <packId>` | Load a disabled pack again, keeping its grants and fingerprint |
| `/dspack disable <packId>` | Unload all capabilities of the pack but keep its record and grants |
| `/dspack remove <packId>` | Confirm, unload, and delete the registration record |
| `/dspack delegate <packId>/<name> <prompt>` | Run a pack agent as a child session, directly from the composer |
| `/dspack help` | Show the command reference |

The short forms are conveniences: `/dspack-list`, `/dspack-status`, `/dspack-add`, `/dspack-rescan`, `/dspack-enable`, `/dspack-disable`, `/dspack-remove`, and `/dspack-delegate`.

- `<packId>` comes from `/dspack list`, for example `acme-review`.
- An agent's `<name>` comes from the `agents` section of `/dspack status <packId>`; its full reference is `<packId>/<name>`, for example `acme-review/fixer`.
- Human commands use hyphens (`/dspack-list`), while model tools use underscores (`dspack_list`); the two names are not interchangeable.

The Web GUI also has a **dspack-loader** entry in the left sidebar. Its panel shows every registered pack and offers details, rescan, enable, disable, add, and remove directly, without remembering commands. Each action's result appears in the call log below the pack list. The model still has no add or trust tools.

## Use it through AI

You do not need to remember model tool names. Ask for what you want in natural language, and the model chooses and calls the appropriate tool:

| Model tool | Purpose | You can say |
|---|---|---|
| `dspack_list` | List registered packs with status, grants, and diagnostics | "Which dspack packs are loaded?" |
| `dspack_status` | Show one pack's detailed status and diagnostics | "Show me acme-review's status and diagnostics." |
| `dspack_rescan` | Re-read one pack or all packs from disk | "Rescan acme-review." |
| `dspack_delegate` | Start a child session for a pack agent | "Have acme-review/fixer check README.md for spelling mistakes; list issues only." |
| `dspack_list_conversations` | List continuable conversations of loaded dspack agents | "Show the existing fixer conversations." |
| `dspack_send_message` | Continue one existing dspack conversation | "Continue that fixer conversation and check README.md again." |

The `dspack_delegate` tool description lists the agents that can currently be delegated to. Include the full `<packId>/<name>` in your request to avoid guesswork. Delegated work runs asynchronously; its result later arrives as a message in the current session, so continue the conversation to use it. The tool is available when there is a delegable agent.

Every `dspack_delegate` call starts a **new** conversation. To keep working in the same subagent conversation, use `dspack_send_message` with its `subagentId` (from the earlier delegation result or `dspack_list_conversations`). An idle or finished child is cold-resumed by DSH, so its dspack instructions and tool scope are still in force.

The model can list, inspect, rescan, and delegate, but it **cannot register, remove, or change grants**. Only a person can do that through `/dspack add`, `/dspack remove`, or the Web GUI panel.

How each kind of pack capability is used:

| Pack capability | How to use it |
|---|---|
| Skill | Describe the task and mention the skill name, for example "Use acme-triage to explain this test failure"; the model loads that skill |
| MCP tools | After granting access, ask the model to call one, for example "Call the acme-review echo tool with the text hello" |
| Agents | Ask the model to delegate in natural language, or run `/dspack delegate <packId>/<name> <prompt>` yourself; an agent with `expose: session` can also be selected as the session mode for a new conversation |
| Commands | Type the pack's command yourself, for example `/review README.md`; it hands the rendered content to the model |
| Hooks | Once granted, they run automatically on their declared events rather than being called by the model; the example hook denies shell commands containing `rm -rf` |

## Documentation index (technical implementation docs)

This README covers the overview, installation, and first use. The following are the **detailed technical implementation documents**, split by topic. Use them and the source for exact command parameters, fields, defaults, load and unload semantics, security boundaries, and troubleshooting. The detailed documents are currently written in Chinese.

| Path | Contents |
|---|---|
| [docs/README.md](docs/README.md) | Documentation index and one-minute model |
| [docs/01-architecture.md](docs/01-architecture.md) | Where the loader sits in DSH, lifecycle, registration points, and implementation choices |
| [docs/02-skills.md](docs/02-skills.md) | Skill discovery, mapping, precedence, and conflict handling |
| [docs/03-mcp.md](docs/03-mcp.md) | MCP configuration, transports, mounting, tool naming, and trust |
| [docs/04-agents.md](docs/04-agents.md) | Agent presets, child-session injection, tool restriction, and delegation |
| [docs/05-commands.md](docs/05-commands.md) | Pack command parsing, template rendering, registration, and execution |
| [docs/06-hooks.md](docs/06-hooks.md) | Hook events, envelopes, decisions, subprocesses, and security boundaries |
| [docs/07-trust-and-registry.md](docs/07-trust-and-registry.md) | Registration records, fingerprints, startup reconciliation, `needs-review`, and atomic writes |
| [docs/08-surface.md](docs/08-surface.md) | Complete command and tool tables, examples, naming boundaries, and output visibility |
| [docs/09-troubleshooting.md](docs/09-troubleshooting.md) | Common failures and fixes |
| [docs/10-test-prompt.md](docs/10-test-prompt.md) | End-to-end acceptance prompt and expected results for the example pack |
| [docs/11-gaps.md](docs/11-gaps.md) | Known gaps, deliberate deviations, and test coverage status |
| [docs/12-panel.md](docs/12-panel.md) | Web GUI panel, host routes, data protocol, and security model |
| [docs/13-distribution.md](docs/13-distribution.md) | Distribution routes, other install sources, rename checklist, and install troubleshooting |
| [docs/14-feasibility-analysis.md](docs/14-feasibility-analysis.md) | Historical feasibility analysis (background, not normative) |
| [SPEC.md](SPEC.md) | dspack pack format, trust model, and extension conventions |
| [GLOSSARY.md](GLOSSARY.md) | Terminology |
| [tests/README.md](tests/README.md) | Automated test coverage and how to run it |
| [AGENTS.md](AGENTS.md) | Contribution rules, documentation map, tests, and release flow |
| [CHANGELOG.md](CHANGELOG.md) | Observable changes in each version |

License: [MIT](LICENSE).
