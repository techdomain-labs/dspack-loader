# tests

`node:test` regression suite for `@techdomain-ai/dspack-loader`. It runs under plain
Node with no DSH installation and no network: every pack is written into a
temporary directory, and the manager is driven through a fake host context.

## Run

```bash
npm test
```

That is:

```bash
node --test tests/*.test.mjs
```

Each file runs in its own process (the `node:test` default). The suite keeps no
cross-file state — every test builds its own temp directory and fake context —
so per-file isolation is what CI runs on Ubuntu and Windows with Node 22 and 24.
The older `--test-isolation=none` flag is deliberately gone: Node 22 rejects it
as a bad option, and passing a directory (`node --test tests/`) is not portable
across those versions either.

## Layout

| File | Covers |
|---|---|
| `helpers.mjs` | Temp packs, valid skill/agent/command fixtures, fake `ctx` with recorded registrations, registry record builder |
| `manifest.test.mjs` | `plugin.json` parsing, native manifest/version, path containment, `packId` rules, `pack.id-conflict`, fingerprint stability/drift, `meta.icon` |
| `skills.test.mjs` | One-level discovery, kebab-case validation, within-pack duplicates, cross-pack conflict resolution, shadowed provider behavior |
| `mcp.test.mjs` | `mcp.json` stdio/HTTP/SSE parsing, trust keys, `cwd` containment, `serverName` namespacing |
| `agents.test.mjs` | `.agent.md` validation, abstract tool vocabulary, model spec, session-preset rows and `dspack-gate` allow list |
| `delegation.test.mjs` | `dspack_delegate` starts a fresh spawn child per call; `dspack_send_message` conversation-ownership checks and delivery; `dspack_list_conversations` filtering and limit; delegation tools follow the loaded agent set; cold-resume re-injection (and preset-backed children left alone) |
| `commands.test.mjs` | Command file validation and `$ARGUMENTS` / `$1` / `$$` rendering, registration and follow-up turn; the nine `/dspack*` slash commands, including whitespace-only input |
| `hooks.test.mjs` | `hooks.json` validation (events, matcher, timeout, `cwd`, `onError`, env), pre/post aggregation and decision mapping |
| `diff.test.mjs` | Declared-surface collection, re-registration diff, “no changes”, capability grant diff |
| `registry.test.mjs` | Record normalization, `$DSH_HOME` resolution, corrupt-registry backup, atomic round-trip |
| `loader.test.mjs` | Manager integration: cross-pack skill conflict and recovery, pack-id conflict, enable/disable, re-add diff and grant preservation, icon in list/status, panel paths (`inspectPack` / `registerPack` / `forgetPack`) |
| `web.test.mjs` | Panel routes: payload shape, `GET` / `HEAD` / `405` / `415` / `400` / `500`, and all seven actions including `inspect` / `add` / `remove` |
| `client.test.mjs` | Panel bundle in a vm sandbox with a React stand-in: slot registrations, sidebar label and glyph, pack-card buttons, framed call-log records, add/remove dialogs, empty and error states |

## Writing a new case

1. Create a pack with `makePack(t, { name, manifest, files })`.
2. Parse it with `parsePack` when the test needs a valid registry record
   (`recordFor(parsed, { skills: true })`).
3. For manager tests, use `setupManager(t, records, { ask })`; `ask` receives
   the `userQuestions.ask` request and returns the answer batch.
4. Assert on the fake `registry` (for example
   `registry.skills.get('dspack:my-pack')`) rather than on DSH internals.

What the suite intentionally does **not** cover: the real GUI, live MCP
transport startup, hook subprocess execution, or non-Windows shell behavior.
Those remain manual acceptance items; see
[docs/11-gaps.md](../docs/11-gaps.md).
