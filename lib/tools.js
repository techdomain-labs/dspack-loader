/**
 * Model-facing dspack tools: read-only inspection plus delegation.
 *
 * Definitions are plain objects accepted by `ctx.tools.register`; no
 * `@deepseek-ai/dsh-tools` import is needed.
 *
 * @module @techdomain-ai/dspack-loader/lib/tools
 */

/** Maximum characters rendered into one tool result. */
const RENDER_LIMIT = 24000

/** Plain JSON-schema object node. */
function objectSchema(properties, required = []) {
  return { type: 'object', properties, required, additionalProperties: false }
}

/** Clamp one rendered text block. */
function clamp(text) {
  return text.length > RENDER_LIMIT ? `${text.slice(0, RENDER_LIMIT)}\n… truncated` : text
}

/** Render one JSON value, used as a fallback and for unexpected shapes. */
function renderJson(value) {
  let text
  try {
    text = JSON.stringify(value, null, 2) ?? 'null'
  } catch {
    text = String(value)
  }
  return clamp(text)
}

/** Build one tool definition. */
function defineTool({ name, description, parameters, output, execute, render }) {
  return {
    name,
    description,
    parameters,
    output: {
      schema: output ?? objectSchema({}),
      render: (_args, value) => [{ type: 'text', text: clamp(render ? render(value) : renderJson(value)) }],
    },
    isConcurrencySafe: () => name !== 'dspack_rescan',
    async execute(args, exec) {
      const value = await execute(args ?? {}, exec)
      // Tool results must be lossless JSON: drop undefined fields and Dates.
      return JSON.parse(JSON.stringify(value ?? null))
    },
  }
}

/** One-line capability summary. */
function capabilityLine(pack) {
  const granted = Object.entries(pack.capabilities ?? {})
    .filter(([, enabled]) => enabled === true)
    .map(([key]) => key)
  return granted.length === 0 ? '(none granted)' : granted.join(', ')
}

/** One-line loaded-count summary. */
function countLine(pack) {
  const counts = pack.counts ?? {}
  return [
    `${counts.skills ?? 0} skills`,
    `${counts.mcpServers ?? 0} MCP servers`,
    `${counts.agents ?? 0} agents`,
    `${counts.commands ?? 0} commands`,
    `${counts.hooks ?? 0} hooks`,
  ].join(' · ')
}

/** Human-readable diagnostics, or a single "none" line. */
function diagnosticLines(diagnostics) {
  if (!Array.isArray(diagnostics) || diagnostics.length === 0) return ['  diagnostics: none']
  const lines = ['  diagnostics:']
  for (const entry of diagnostics) lines.push(`    ${entry.severity}: ${entry.code}: ${entry.message}`)
  return lines
}

/** `dspack_list` renderer: a usable answer even when nothing is registered. */
export function renderList(value) {
  const packs = Array.isArray(value?.packs) ? value.packs : []
  if (packs.length === 0) {
    return [
      'dspack · 0 packs registered',
      '',
      'The registry is empty, so no skills, MCP servers, agents, commands or hooks come from dspack.',
      'Register a pack with the human command: /dspack-add <absolute path to a dspack directory>',
      'The trust dialog then lists everything that would load and asks which capabilities to grant.',
    ].join('\n')
  }
  const lines = [`dspack · ${value.total ?? packs.length} registered pack${(value.total ?? packs.length) === 1 ? '' : 's'}`]
  for (const pack of packs) {
    lines.push('')
    lines.push(`${pack.id}  [${pack.status}]  ${pack.name}`)
    lines.push(`  path: ${pack.path}`)
    if (pack.icon !== undefined) {
      lines.push(`  icon: ${pack.icon.path ?? pack.icon.declared} (${pack.icon.exists ? 'present' : 'missing'})`)
    }
    if (pack.enabled === false) lines.push('  enabled: false')
    lines.push(`  granted: ${capabilityLine(pack)}`)
    lines.push(`  loaded: ${countLine(pack)}`)
    lines.push(...diagnosticLines(pack.diagnostics))
  }
  return lines.join('\n')
}

/** `dspack_status` renderer. */
export function renderStatus(value) {
  const pack = value?.pack
  if (pack === undefined) return 'dspack · no such pack'
  const lines = [
    `${pack.id}  [${pack.status}]  ${pack.name}`,
    `path: ${pack.path}`,
    ...(pack.icon === undefined
      ? []
      : [`icon: ${pack.icon.path ?? pack.icon.declared} (${pack.icon.exists ? 'present' : 'missing'})`]),
    `enabled: ${pack.enabled}`,
    `granted: ${capabilityLine(pack)}`,
    `loaded: ${countLine(pack)}`,
    '',
    `trust fingerprint: ${pack.trust?.fingerprint ?? '(none)'}`,
    `current fingerprint: ${pack.trust?.currentFingerprint ?? '(unknown)'}`,
    `granted: ${pack.trust?.grantedAt ?? '(never)'} by ${pack.trust?.grantedBy ?? '(unknown)'}`,
  ]
  if (Array.isArray(pack.drift) && pack.drift.length > 0) {
    lines.push('', 'drifted files:')
    for (const file of pack.drift) lines.push(`  - ${file}`)
  }
  if (Array.isArray(pack.skills) && pack.skills.length > 0) {
    lines.push('', `skills (${pack.skills.length}):`)
    for (const skill of pack.skills) lines.push(`  - ${skill}`)
  }
  if (Array.isArray(pack.mcpServers) && pack.mcpServers.length > 0) {
    lines.push('', `MCP servers (${pack.mcpServers.length}):`)
    for (const server of pack.mcpServers) lines.push(`  - ${server.name} [${server.transport}] serverName=${server.serverName}`)
  }
  if (Array.isArray(pack.agents) && pack.agents.length > 0) {
    lines.push('', `agents (${pack.agents.length}):`)
    for (const agent of pack.agents) lines.push(`  - ${agent.name} (${agent.expose}) tools: ${agent.tools.join(', ')}`)
  }
  if (Array.isArray(pack.commands) && pack.commands.length > 0) {
    lines.push('', `commands (${pack.commands.length}):`)
    for (const command of pack.commands) lines.push(`  - /${command}`)
  }
  if (Array.isArray(pack.hooks) && pack.hooks.length > 0) {
    lines.push('', `hooks (${pack.hooks.length}):`)
    for (const hook of pack.hooks) {
      const matcher = hook.matcher === undefined ? '' : ` matcher=${hook.matcher}`
      lines.push(`  - ${hook.event}${matcher}: ${hook.command}`)
    }
  }
  if (pack.manifest !== undefined && pack.manifest !== null) {
    lines.push('', `manifest: schemaVersion=${pack.manifest.schemaVersion ?? '(absent)'} title=${JSON.stringify(pack.manifest.title)}`)
    const paths = Object.entries(pack.manifest.capabilities ?? {})
      .filter(([, entry]) => entry.enabled)
      .map(([key, entry]) => `${key}=${entry.paths.join(',')}`)
    if (paths.length > 0) lines.push(`capability paths: ${paths.join('  ')}`)
    if (Array.isArray(pack.manifest.trustFiles) && pack.manifest.trustFiles.length > 0) {
      lines.push(`trust files: ${pack.manifest.trustFiles.join(', ')}`)
    }
  }
  lines.push('')
  lines.push(...diagnosticLines(pack.diagnostics))
  if (Array.isArray(pack.registryDiagnostics) && pack.registryDiagnostics.length > 0) {
    lines.push('registry diagnostics:')
    for (const entry of pack.registryDiagnostics) lines.push(`  ${entry.severity}: ${entry.code}: ${entry.message}`)
  }
  return lines.join('\n')
}

/** `dspack_rescan` renderer. */
export function renderRescan(value) {
  const packs = Array.isArray(value?.packs) ? value.packs : []
  if (packs.length === 0) return 'dspack · no packs registered, nothing to re-scan'
  const lines = ['dspack · re-scanned']
  for (const pack of packs) {
    lines.push(`${pack.id}  [${pack.status}]  ${countLine(pack)}`)
    for (const entry of pack.diagnostics ?? []) lines.push(`  ${entry.severity}: ${entry.code}: ${entry.message}`)
  }
  return lines.join('\n')
}

/** `dspack_delegate` renderer. */
function renderDelegate(value) {
  if (value?.status !== 'accepted') return renderJson(value)
  return [
    `dspack · delegation accepted by ${value.agent}`,
    `child session: ${value.subagentId}`,
    '',
    'The child runs in its own session with that agent\'s instructions and tool set.',
    'Its result arrives as a later message. To continue this same conversation, call dspack_send_message with this child session id; dspack_list_conversations lists existing conversations.',
  ].join('\n')
}

/** `dspack_send_message` renderer. */
function renderSendMessage(value) {
  if (value?.status !== 'accepted') return renderJson(value)
  return [
    `dspack · message delivered to ${value.agent}`,
    `child session: ${value.subagentId}`,
    `message id: ${value.messageId}`,
    '',
    'The child continues in the same conversation; its reply arrives as a later message.',
  ].join('\n')
}

/** `dspack_list_conversations` renderer. */
function renderConversations(value) {
  const conversations = Array.isArray(value?.conversations) ? value.conversations : []
  if (conversations.length === 0) {
    return [
      'dspack · no subagent conversations',
      'Use dspack_delegate to start a new conversation.',
    ].join('\n')
  }
  const lines = [`dspack · ${value.total ?? conversations.length} subagent conversation(s)`]
  for (const conversation of conversations) {
    const name = typeof conversation.name === 'string' && conversation.name !== '' ? `  name: ${conversation.name}` : ''
    lines.push(`${conversation.subagentId}  ${conversation.agent}  [${conversation.activity}]${name}`)
  }
  return lines.join('\n')
}

/** `dspack_list`: every registered pack with its status and capability flags. */
export function listTool(manager) {
  return defineTool({
    name: 'dspack_list',
    description:
      'List the dspack capability packs registered in this Harness: id, name, path, enabled flag, load status ' +
      '(ok | partial | needs-review | failed | missing | disabled), authorized capabilities, loaded counts and ' +
      'diagnostics. An empty registry is normal and reports how to register a pack.',
    parameters: objectSchema({
      limit: { type: 'number', description: 'Maximum number of packs to return. Defaults to 50.' },
    }),
    output: objectSchema({
      packs: { type: 'array', items: { type: 'object' } },
      total: { type: 'number' },
    }),
    execute: (args) => manager.listPacks(args.limit),
    render: renderList,
  })
}

/** `dspack_status`: one pack's full state, including fingerprint drift. */
export function statusTool(manager) {
  return defineTool({
    name: 'dspack_status',
    description:
      'Show one dspack pack in detail: status, authorized and loaded capabilities, trust fingerprint, drifting files ' +
      'when the fingerprint no longer matches, loaded skills, MCP servers, agents, commands and hooks, and every ' +
      'diagnostic with its code.',
    parameters: objectSchema({
      id: { type: 'string', description: 'Exact pack id from dspack_list.' },
    }, ['id']),
    output: objectSchema({ pack: { type: 'object' } }),
    execute: (args) => manager.packStatus(args.id),
    render: renderStatus,
  })
}

/** `dspack_rescan`: reload one pack or every pack from disk. */
export function rescanTool(manager) {
  return defineTool({
    name: 'dspack_rescan',
    description:
      'Re-read one dspack pack (or every pack) from disk, unload its previously registered capabilities and load it ' +
      'again. A changed trust fingerprint downgrades execution capabilities to needs-review instead of granting them.',
    parameters: objectSchema({
      id: { type: 'string', description: 'Pack id to re-scan; omit to re-scan every registered pack.' },
    }),
    output: objectSchema({ packs: { type: 'array', items: { type: 'object' } } }),
    execute: (args) => manager.rescanPacks(args.id),
    render: renderRescan,
  })
}

/** `dspack_delegate`: run one dspack agent as a child session. */
export function delegateTool(manager, description) {
  return defineTool({
    name: 'dspack_delegate',
    description,
    parameters: objectSchema({
      agent: { type: 'string', description: 'Target agent as <packId>/<name>, exactly as listed in the description.' },
      prompt: { type: 'string', description: 'The complete, self-contained task for that agent.' },
    }, ['agent', 'prompt']),
    output: objectSchema({
      subagentId: { type: 'string' },
      agent: { type: 'string' },
      status: { type: 'string' },
    }),
    execute: (args, exec) => manager.delegate(args, exec),
    render: renderDelegate,
  })
}

/** `dspack_send_message`: continue an existing dspack child conversation. */
export function sendMessageTool(manager) {
  return defineTool({
    name: 'dspack_send_message',
    description:
      'Continue an existing dspack subagent conversation by sending it another message. The target must be a ' +
      'conversation of the named agent that was started from this session by dspack_delegate; pass the subagentId ' +
      'returned by dspack_delegate or dspack_list_conversations. A running child receives the message at its next ' +
      'step; an idle or finished child starts a new turn and its persisted session is resumed when needed. Returns ' +
      'delivery acceptance, not the reply; the reply arrives later as a completion message. Use this when the same ' +
      'conversation should keep working; use dspack_delegate to start a separate new conversation.',
    parameters: objectSchema({
      agent: { type: 'string', description: 'Target agent as <packId>/<name>, exactly as listed in the delegate tool description; it must match the conversation owner.' },
      subagentId: { type: 'string', description: 'The conversation to continue: a subagentId returned by dspack_delegate or dspack_list_conversations.' },
      message: { type: 'string', description: 'The complete, self-contained follow-up message for that conversation.' },
    }, ['agent', 'subagentId', 'message']),
    output: objectSchema({
      subagentId: { type: 'string' },
      agent: { type: 'string' },
      status: { type: 'string' },
      messageId: { type: 'string' },
    }),
    execute: (args, exec) => manager.sendMessage(args, exec),
    render: renderSendMessage,
  })
}

/** `dspack_list_conversations`: list continuable dspack child conversations. */
export function listConversationsTool(manager) {
  return defineTool({
    name: 'dspack_list_conversations',
    description:
      'List the existing continuable dspack subagent conversations created from this session, with their subagentId, ' +
      'agent, name and activity (running | inactive). Use a returned subagentId with dspack_send_message to continue ' +
      'that conversation instead of starting a new one with dspack_delegate. Only conversations whose agent is ' +
      'currently loaded are listed. Omit agent to list conversations of every dspack agent.',
    parameters: objectSchema({
      agent: { type: 'string', description: 'Optional <packId>/<name> filter, exactly as listed in the delegate tool description.' },
      limit: { type: 'number', description: 'Maximum number of conversations to return. Defaults to 50.' },
    }),
    output: objectSchema({
      conversations: { type: 'array', items: { type: 'object' } },
      total: { type: 'number' },
    }),
    execute: (args, exec) => manager.listConversations(args, exec),
    render: renderConversations,
  })
}

/** Compose the delegate tool description from the live delegable agents. */
export function delegateDescription(agents) {
  const lines = [
    'Run one agent declared by a dspack pack in a NEW child session and return its durable child id.',
    'Every call starts a fresh conversation, even for the same agent; to send a follow-up to an existing dspack child,',
    'use dspack_send_message with its subagentId instead (dspack_list_conversations lists them).',
    'The child receives the task and its own instructions; you receive the result later, not its intermediate steps.',
    'When the user names one of these agents or asks to "start"/"use" it (for example "let fixer check this"), call this tool',
    'with that agent; an exposed session agent and a subagent-only agent are both delegable.',
    'Available agents:',
  ]
  for (const agent of agents) {
    lines.push(
      `- ${agent.ref} (${agent.expose}): ${agent.description}` +
        (agent.packName === undefined ? '' : ` [pack ${agent.packName}]`),
    )
  }
  if (agents.length === 0) lines.push('- (none registered)')
  return lines.join('\n')
}
