/**
 * Shared fixtures for the dspack-loader test suite.
 *
 * Everything here is plain Node: no DSH installation, no network, no global
 * state. Packs are written into a per-test temporary directory, and the
 * manager is driven through a small fake `ctx` that records registrations.
 */

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/** Create a temporary directory removed when the test finishes. */
export async function tempDir(t, prefix = 'dspack-test-') {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix))
  t.after(async () => {
    await rm(directory, { recursive: true, force: true })
  })
  return directory
}

/** Write a map of pack-relative paths; objects are serialized as JSON. */
export async function writeFiles(root, files) {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative)
    await mkdir(path.dirname(file), { recursive: true })
    const text = typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`
    await writeFile(file, text, 'utf8')
  }
}

/**
 * Create one pack directory.
 *
 * @param options.name `plugin.json.name`
 * @param options.manifest `com.deepseek.dsh/manifest.json` body without
 *   `schemaVersion`; omit for a pack with no native manifest
 * @param options.files extra pack-relative files
 */
export async function makePack(t, { name = 'acme-review', manifest, files = {} } = {}) {
  const root = await tempDir(t, 'dspack-pack-')
  const written = {
    'plugin.json': { $schema: 'https://agent-plugins.dev/schema/v1.json', name },
    ...files,
  }
  if (manifest !== undefined) {
    written['com.deepseek.dsh/manifest.json'] = { schemaVersion: 1, ...manifest }
  }
  await writeFiles(root, written)
  return root
}

/** A valid `SKILL.md` body. */
export function skillMarkdown(name, description = `${name} skill`) {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nDo the thing.\n`
}

/** A valid `.agent.md` body. */
export function agentMarkdown(name, { description = `${name} agent`, expose = 'subagent', tools, body = 'Follow the instructions.' } = {}) {
  const lines = ['---', `name: ${name}`, `description: ${description}`, `expose: ${expose}`]
  if (tools !== undefined) lines.push(`tools: [${tools.join(', ')}]`)
  lines.push('---', '', body, '')
  return lines.join('\n')
}

/** A valid command Markdown body. */
export function commandMarkdown(name, { description = `${name} command`, hint, body = 'Run $ARGUMENTS now.' } = {}) {
  const lines = ['---', `name: ${name}`, `description: ${description}`]
  if (hint !== undefined) lines.push(`argument-hint: ${hint}`)
  lines.push('---', '', body, '')
  return lines.join('\n')
}

/** Read one JSON file. */
export async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'))
}

/**
 * A fake host context that satisfies every service the manager touches.
 *
 * Registrations are recorded by name so a test can invoke a skill provider or
 * inspect a registered command; destructive services (MCP, subprocess,
 * subagents) are inert unless a test overrides them.
 */
export function createFakeCtx({ ask, overrides = {} } = {}) {
  const registry = {
    tools: new Map(),
    skills: new Map(),
    commands: new Map(),
    presets: new Map(),
    events: new Map(),
  }
  const requests = []
  const ctx = {
    logger: { warn() {}, error() {}, info() {}, debug() {} },
    tools: {
      register(definition) {
        registry.tools.set(definition.name, definition)
        return () => registry.tools.delete(definition.name)
      },
      schemas() {
        return [...registry.tools.values()].map((definition) => ({ name: definition.name }))
      },
      restrict() {
        return () => {}
      },
      guard() {
        return () => {}
      },
    },
    skills: {
      registerProvider(create) {
        const provider = create({ signal: undefined })
        registry.skills.set(provider.name, provider)
        return () => registry.skills.delete(provider.name)
      },
    },
    commands: {
      register(definition) {
        registry.commands.set(definition.name, definition)
        return () => registry.commands.delete(definition.name)
      },
    },
    agentPresets: {
      register(preset) {
        registry.presets.set(preset.id, preset)
        return () => registry.presets.delete(preset.id)
      },
      async resolve(id) {
        return registry.presets.get(id)
      },
      composedPreset() {
        return undefined
      },
    },
    subagents: {
      async startActivation() {
        throw new Error('fake subagents service is not configured for this test')
      },
    },
    userQuestions: {
      async ask(request) {
        requests.push(request)
        if (ask !== undefined) return ask(request)
        return {
          answers: request.questions.map((question) => ({ id: question.id, selected: [] })),
        }
      },
    },
    subprocess: {
      spawn() {
        throw new Error('fake subprocess service is not configured for this test')
      },
      async resolveExecutable() {
        return process.platform === 'win32' ? 'pwsh.exe' : 'sh'
      },
    },
    on(event, handler) {
      const handlers = registry.events.get(event) ?? new Set()
      handlers.add(handler)
      registry.events.set(event, handlers)
      return () => handlers.delete(handler)
    },
    effect(fn) {
      const dispose = fn()
      return () => dispose?.()
    },
    plugin() {
      return { await: async () => {}, dispose: async () => {} }
    },
    get() {
      return undefined
    },
    inject() {
      throw new Error('fake inject is not used by the manager')
    },
  }
  for (const [key, value] of Object.entries(overrides)) ctx[key] = value
  return { ctx, registry, requests }
}

/**
 * Build one registry record whose trust already matches the pack on disk.
 *
 * @param parsed result of `parsePack`
 * @param capabilities capability grant map
 * @param extra record fields to override
 */
export function recordFor(parsed, capabilities, extra = {}) {
  return {
    id: parsed.id,
    name: parsed.name,
    path: parsed.root.split(path.sep).join('/'),
    enabled: true,
    capabilities: {
      skills: false,
      agents: false,
      'mcp-http': false,
      'mcp-stdio': false,
      commands: false,
      hooks: false,
      ...capabilities,
    },
    trust: {
      fingerprint: parsed.fingerprint,
      files: parsed.files,
      grantedAt: '2026-11-08T00:00:00.000Z',
      grantedBy: 'user',
    },
    ...extra,
  }
}

/** Answer a multi-select trust question with the given capability labels. */
export function answerTrust(labels) {
  return {
    answers: [{ id: 'capabilities', selected: labels }],
  }
}

/** Answer the remove confirmation with `Remove` or `Keep`. */
export function answerConfirm(label) {
  return {
    answers: [{ id: 'confirm', selected: [label] }],
  }
}
