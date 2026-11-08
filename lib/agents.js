/**
 * Agents capability (DSH native): `com.deepseek.dsh/agents/<name>.agent.md`.
 *
 * Two exposure levels:
 * - `session`  registers an Agent Preset (`<packId>.<name>`) built from the
 *              standard composition, with the agent body as persona.
 * - `subagent` registers nothing visible; `dspack_delegate` starts a child
 *              with the inherited composition and the loader injects the
 *              body and the tool allow list on `agent/created`.
 *
 * @module @techdomain-ai/dspack-loader/lib/agents
 */

import path from 'node:path'
import {
  asError,
  isFile,
  isKebabCase,
  listOneLevel,
  parseFrontmatter,
  readTextIfExists,
} from './util.js'

/** Abstract tool vocabulary of the specification. */
export const ABSTRACT_TOOLS = [
  'fs',
  'fs_search',
  'shell',
  'jobs',
  'schedule',
  'skill',
  'goal',
  'todo',
  'ask_user',
  'web',
  'present',
  'mcp',
]

/** Abstract tool name to concrete model-facing tool names. */
export const TOOL_NAMES = {
  fs: ['read', 'write', 'edit'],
  fs_search: ['glob', 'grep'],
  shell: process.platform === 'win32' ? ['pwsh'] : ['bash'],
  jobs: ['job_output', 'job_list', 'job_kill'],
  schedule: ['schedule_create', 'schedule_list', 'schedule_delete', 'schedule_update'],
  skill: ['skill'],
  goal: ['get_goal', 'create_goal', 'update_goal'],
  todo: ['todo_write'],
  ask_user: ['ask_user_question'],
  web: ['web_search', 'web_fetch'],
  present: ['present'],
}

/** Default abstract tool set: the vocabulary minus delegation and host tooling. */
export const DEFAULT_AGENT_TOOLS = ABSTRACT_TOOLS.filter((name) => name !== 'mcp')

/** Stable package of our own gate row (never imported, only mounted by name). */
export const LOADER_PACKAGE = '@techdomain-ai/dspack-loader/gate'

/** Discover every agent declaration under the configured roots. */
export async function discoverAgents(roots, packId, signal) {
  const agents = []
  const diagnostics = []
  const seen = new Set()
  for (const root of roots) {
    const entries = await listOneLevel(root, signal)
    for (const entry of entries) {
      signal?.throwIfAborted()
      if (!entry.isFile() || !entry.name.endsWith('.agent.md')) continue
      const file = path.join(root, entry.name)
      const base = entry.name.slice(0, -'.agent.md'.length)
      const read = await readAgentFile(file, base)
      if (read.error !== undefined) {
        diagnostics.push({ code: 'agent.invalid', severity: 'error', message: `${file}: ${read.error}`, path: file })
        continue
      }
      if (seen.has(read.agent.name)) {
        diagnostics.push({ code: 'agent.invalid', severity: 'error', message: `${file}: duplicate agent "${read.agent.name}" in this pack`, path: file })
        continue
      }
      seen.add(read.agent.name)
      agents.push({ ...read.agent, packId })
    }
  }
  agents.sort((left, right) => left.name.localeCompare(right.name))
  return { agents, diagnostics }
}

/** Read and validate one `.agent.md` file. */
export async function readAgentFile(file, expectedName) {
  let text
  try {
    text = await readTextIfExists(file)
  } catch (error) {
    return { error: asError(error).message }
  }
  if (text === undefined) return { error: 'file disappeared while scanning' }
  const { data, body } = parseFrontmatter(text)
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  if (name === '') return { error: 'frontmatter must declare "name"' }
  if (!isKebabCase(name)) return { error: `agent name "${name}" must be kebab-case` }
  if (expectedName !== undefined && name !== expectedName) {
    return { error: `frontmatter name "${name}" must equal the file name "${expectedName}"` }
  }
  const description = typeof data.description === 'string' ? data.description.trim() : ''
  if (description === '') return { error: 'frontmatter must declare "description"' }
  const instructions = body.trim()
  if (instructions === '') return { error: 'agent body (instructions) is empty' }

  const expose = data.expose === undefined ? 'subagent' : data.expose
  if (expose !== 'session' && expose !== 'subagent') {
    return { error: `"expose" must be "session" or "subagent" (got ${JSON.stringify(expose)})` }
  }

  const tools = resolveToolSpec(data.tools)
  if (tools.error !== undefined) return { error: tools.error }

  const model = resolveModelSpec(data.model)

  return {
    agent: {
      name,
      description,
      instructions,
      expose,
      tools: tools.selection,
      toolsListed: tools.listed,
      model: model.value,
      file,
    },
  }
}

/** Parse the `tools` frontmatter field. */
export function resolveToolSpec(raw) {
  if (raw === undefined || raw === null) return { selection: new Set(DEFAULT_AGENT_TOOLS), listed: false }
  if (!Array.isArray(raw)) return { error: '"tools" must be an inline array of abstract tool names' }
  const selection = new Set()
  for (const entry of raw) {
    const name = String(entry).trim()
    if (!ABSTRACT_TOOLS.includes(name)) {
      return { error: `unknown abstract tool "${name}"; expected one of ${ABSTRACT_TOOLS.join(', ')}` }
    }
    selection.add(name)
  }
  return { selection, listed: true }
}

/** Map `model` frontmatter onto `AgentOptions`. */
export function resolveModelSpec(raw) {
  if (raw === undefined || raw === null) return { value: undefined }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { value: undefined, error: true }
  }
  const options = {}
  if (typeof raw.provider === 'string' && raw.provider !== '') options.provider = raw.provider
  if (typeof raw.model === 'string' && raw.model !== '') options.model = raw.model
  const effort = raw['reasoning-effort'] ?? raw.reasoningEffort
  if (typeof effort === 'string' && effort !== '') options.reasoningEffort = effort
  return { value: Object.keys(options).length === 0 ? undefined : options }
}

/** Concrete tool names selected by one agent definition. */
export function selectedToolNames(definition) {
  const names = new Set()
  for (const abstract of definition.tools) {
    for (const name of TOOL_NAMES[abstract] ?? []) names.add(name)
  }
  return names
}

/**
 * Build the Agent Preset definition for an `expose: session` agent.
 *
 * @param definition parsed agent
 * @param options.packId pack id
 * @param options.mcpTools global MCP tool names belonging to this pack
 * @returns `PresetDefinition` accepted by `ctx.agentPresets.register`
 */
export function buildSessionPreset(definition, { packId, mcpTools = [] }) {
  const selection = definition.tools
  const rows = [
    {
      id: 'persona',
      name: '@deepseek-ai/dsh-persona',
      config: { prefix: definition.instructions },
    },
    { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: 65536 } },
    { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
  ]

  if (selection.has('shell')) {
    rows.push(
      { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: process.platform === 'win32' },
      { id: 'tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh', disabled: process.platform !== 'win32' },
    )
  }
  if (selection.has('fs')) rows.push({ id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' })
  if (selection.has('fs_search')) {
    rows.push({ id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } })
  }
  if (selection.has('jobs')) rows.push({ id: 'tool-jobs', name: '@deepseek-ai/dsh-tool-jobs' })
  if (selection.has('schedule')) rows.push({ id: 'tool-schedule', name: '@deepseek-ai/dsh-tool-schedule' })
  if (selection.has('skill')) {
    rows.push(
      { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
      { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
    )
  }
  if (selection.has('goal')) {
    rows.push(
      { id: 'command-goal', name: '@deepseek-ai/dsh-command-goal' },
      { id: 'tool-goal', name: '@deepseek-ai/dsh-tool-goal' },
    )
  }
  rows.push({
    id: 'compaction',
    name: 'cordis:group',
    group: true,
    // The compaction services must live in a private realm, exactly like the
    // standard preset: the registry rejects a preset whose rows leak services.
    isolate: { compaction: true, toolResultPruner: true },
    config: [
      { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
      { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
      {
        id: 'tool-result-pruner',
        name: '@deepseek-ai/dsh-compaction-tool-result-pruner',
        config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 },
      },
    ],
  })
  if (selection.has('ask_user')) rows.push({ id: 'tool-ask-user', name: '@deepseek-ai/dsh-tool-ask-user' })
  if (selection.has('todo')) rows.push({ id: 'tool-todo', name: '@deepseek-ai/dsh-tool-todo', config: { allowParallelInProgress: true } })
  if (selection.has('web')) rows.push({ id: 'tool-web', name: '@deepseek-ai/dsh-tool-web', config: { fetch: true, searchTimeoutMs: 60000 } })
  if (selection.has('present')) rows.push({ id: 'present', name: '@deepseek-ai/dsh-tool-present' })

  if (definition.toolsListed) {
    const allow = [...selectedToolNames(definition)]
    if (selection.has('mcp')) allow.push(...mcpTools)
    rows.push({
      id: 'dspack-gate',
      name: LOADER_PACKAGE,
      config: { gate: { allow } },
    })
  }

  return {
    id: `${packId}.${definition.name}`,
    name: `${definition.name}`,
    description: definition.description,
    order: 100,
    plugins: rows,
  }
}
