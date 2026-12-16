/**
 * The dspack manager: registration records, startup reconciliation, trust,
 * capability loading and the model/user surface.
 *
 * @module @techdomain-ai/dspack-loader/lib/loader
 */

import { existsSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  asError,
  isDirectory,
  normalizePath,
  resolveInside,
} from './util.js'
import { parsePack, PackParseError } from './manifest.js'
import { defaultRegistryPath, loadRegistry, resolveDshHome, saveRegistry } from './registry.js'
import { discoverSkills, registerSkillProvider, resolveSkillConflicts } from './skills.js'
import { disposeMcpFibers, mountMcpServers, mcpToolNames, parseMcpConfig } from './mcp.js'
import {
  buildSessionPreset,
  discoverAgents,
  selectedToolNames,
} from './agents.js'
import { discoverCommands, registerCommand } from './commands.js'
import { HookRuntime, parseHooksConfig } from './hooks.js'
import { collectSurface, diffSurfaces, formatCapabilityChange, formatSurfaceDiff } from './diff.js'
import {
  delegateDescription,
  delegateTool,
  listConversationsTool,
  listTool,
  rescanTool,
  sendMessageTool,
  statusTool,
} from './tools.js'

/** Trust keys the user authorizes per pack. */
export const TRUST_KEYS = ['skills', 'agents', 'mcp-http', 'mcp-stdio', 'commands', 'hooks']

/** Trust keys granted when the user submits an empty selection. */
const DEFAULT_GRANTED = ['skills', 'agents', 'mcp-http']

/** Statuses the manager owns directly instead of deriving from diagnostics. */
const FIXED_STATUSES = new Set(['missing', 'failed', 'disabled', 'needs-review'])

/** One loaded pack's runtime state. */
class PackState {
  constructor(record) {
    this.record = record
    this.parsed = undefined
    this.status = 'ok'
    this.diagnostics = []
    this.drift = undefined
    this.disposers = []
    this.mcpFibers = []
    this.mcpServers = []
    this.hookPack = undefined
    this.agentDefinitions = undefined
    /** Declared capability snapshot taken at the last successful parse. */
    this.surface = undefined
    /** Effective (published) skill names, used as the ownership table. */
    this.skillNames = undefined
    /** Registered command names, in declaration order. */
    this.commandNames = undefined
    /** Skill names shadowed by an earlier-loaded pack. */
    this.skillExclusions = new Map()
    this.counts = { skills: 0, mcpServers: 0, agents: 0, commands: 0, hooks: 0 }
  }
}

/** The dspack loader plugin body. */
export class DspackManager {
  constructor(ctx, config = {}) {
    this.ctx = ctx
    this.config = config ?? {}
    this.home = typeof this.config.dshHome === 'string' && this.config.dshHome !== ''
      ? path.resolve(this.config.dshHome)
      : resolveDshHome()
    this.registryPath = typeof this.config.registryPath === 'string' && this.config.registryPath !== ''
      ? path.resolve(this.config.registryPath)
      : defaultRegistryPath(this.home)
    this.states = new Map()
    this.registryDiagnostics = []
    this.agentIndex = new Map()
    this.pendingChildren = new Map()
    this.childFibers = new Map()
    this.hookRuntime = new HookRuntime(ctx)
    this.inspectionDisposers = []
    this.delegationDisposers = []
    this.delegateDescriptionText = undefined
    this.commandDisposers = []
    this.pendingWrite = Promise.resolve()
    this.started = false
  }

  /* ------------------------------------------------------------------ */
  /* lifecycle                                                          */
  /* ------------------------------------------------------------------ */

  /** Read the registry and reconcile every record once. */
  async start() {
    if (this.started) return
    this.started = true
    await this.loadRegistryTable()
    for (const state of [...this.states.values()]) {
      await this.reconcile(state, { initial: true })
    }
    this.refreshAgentIndex()
    this.registerInspectionTools()
    this.registerCommands()
    this.refreshHooks()
    this.installChildInjection()
  }

  /** Unload every pack and drop every registration. */
  async dispose() {
    for (const state of [...this.states.values()].reverse()) {
      await this.unloadPack(state)
    }
    this.states.clear()
    this.agentIndex.clear()
    for (const dispose of this.inspectionDisposers.splice(0).reverse()) {
      try {
        dispose()
      } catch {
        // already disposed with the plugin fiber
      }
    }
    for (const dispose of this.commandDisposers.splice(0).reverse()) {
      try {
        dispose()
      } catch {
        // already disposed with the plugin fiber
      }
    }
    for (const dispose of this.delegationDisposers.splice(0).reverse()) {
      try {
        dispose()
      } catch {
        // already disposed with the plugin fiber
      }
    }
    this.delegateDescriptionText = undefined
    this.hookRuntime.setPacks([])
    for (const [id, record] of [...this.childFibers]) {
      this.childFibers.delete(id)
      try {
        await record?.fiber?.dispose?.()
      } catch {
        // child agent disposal owns the lifetime
      }
    }
    this.pendingChildren.clear()
    this.started = false
  }

  /* ------------------------------------------------------------------ */
  /* registry                                                           */
  /* ------------------------------------------------------------------ */

  async loadRegistryTable() {
    const loaded = await loadRegistry(this.registryPath)
    this.registryDiagnostics = loaded.diagnostics.map((entry) => ({ ...entry }))
    this.states = new Map()
    for (const record of loaded.packs) this.states.set(record.id, new PackState(record))
  }
  /** Persist every live record, serialized to keep concurrent commands ordered. */
  async persist() {
    const records = [...this.states.values()].map((state) => state.record)
    const write = this.pendingWrite.then(() => saveRegistry(this.registryPath, records))
    this.pendingWrite = write.catch(() => {})
    await write
  }

  /* ------------------------------------------------------------------ */
  /* reconciliation and loading                                         */
  /* ------------------------------------------------------------------ */

  /** Re-read one pack and (re)load its capabilities. */
  async reconcile(state, { initial = false } = {}) {
    const { record } = state
    state.diagnostics = []
    state.drift = undefined
    state.status = 'ok'
    if (!initial) await this.unloadPack(state)
    if (record.enabled === false) {
      state.status = 'disabled'
      state.diagnostics.push({
        code: 'pack.disabled',
        severity: 'info',
        message: 'pack is disabled; its skills, MCP servers, agents, commands and hooks are unloaded',
      })
      return state
    }
    state.parsed = undefined
    state.surface = undefined
    if (!existsSync(record.path)) {
      state.status = 'missing'
      state.diagnostics.push({ code: 'path.missing', severity: 'error', message: `pack path does not exist: ${record.path}` })
      return state
    }
    if (!(await isDirectory(record.path))) {
      state.status = 'failed'
      state.diagnostics.push({ code: 'path.missing', severity: 'error', message: `pack path is not a directory: ${record.path}` })
      return state
    }
    const existingIds = this.idTable(record.id)
    let parsed
    try {
      parsed = await parsePack(record.path, { existingIds })
    } catch (error) {
      state.status = 'failed'
      const code = error instanceof PackParseError ? error.code : 'manifest.invalid'
      state.diagnostics.push({ code, severity: 'error', message: asError(error).message })
      return state
    }
    state.parsed = parsed
    try {
      // Snapshot the declarations now: a later `/dspack-add` on this same
      // path must compare against what was registered, not against the edited
      // files it is about to read.
      state.surface = await collectSurface(parsed)
    } catch {
      state.surface = undefined
    }
    state.diagnostics.push(...parsed.diagnostics, ...parsed.warnings)
    if (parsed.id !== record.id) {
      this.states.delete(record.id)
      record.id = parsed.id
      this.states.set(record.id, state)
    }
    record.name = parsed.name
    record.path = normalizePath(parsed.root)

    const trusted = this.trustMatches(record, parsed)
    if (!trusted) {
      state.status = 'needs-review'
      state.drift = this.driftFiles(record, parsed)
      state.diagnostics.push({
        code: 'trust.needs-review',
        severity: 'warning',
        message: 'trust fingerprint does not match; MCP and hooks stay disabled until /dspack-add re-authorizes this pack',
      })
    }

    await this.loadCapabilities(state, { executionAllowed: trusted })
    state.status = FIXED_STATUSES.has(state.status)
      ? state.status
      : state.diagnostics.some((entry) => entry.severity === 'error') ? 'partial' : 'ok'
    return state
  }

  /** Whether the recorded fingerprint still describes this pack. */
  trustMatches(record, parsed) {
    if (typeof record.trust.fingerprint !== 'string') return false
    return record.trust.fingerprint === parsed.fingerprint
  }

  /** Files whose recorded digest differs from the current one. */
  driftFiles(record, parsed) {
    const previous = record.trust.files
    const current = parsed.files ?? {}
    if (previous === undefined || previous === null) return Object.keys(current).sort()
    const changed = new Set()
    for (const [file, digest] of Object.entries(current)) {
      if (previous[file] !== digest) changed.add(file)
    }
    for (const file of Object.keys(previous)) {
      if (!(file in current)) changed.add(file)
    }
    return [...changed].sort()
  }

  /** Load every authorized capability of one parsed pack. */
  async loadCapabilities(state, { executionAllowed }) {
    const parsed = state.parsed
    const auth = state.record.capabilities

    if (parsed.capabilities.skills.enabled && auth.skills) {
      await this.loadSkills(state)
    }

    if (parsed.capabilities.mcp.enabled && executionAllowed) {
      await this.loadMcp(state)
    }

    if (parsed.capabilities.agents.enabled && auth.agents) {
      await this.loadAgents(state)
    }

    if (parsed.capabilities.commands.enabled && auth.commands) {
      await this.loadCommands(state)
    }

    if (parsed.capabilities.hooks.enabled && auth.hooks && executionAllowed) {
      await this.loadHooks(state)
    }
  }

  /**
   * Load one pack's skills and resolve cross-pack name conflicts.
   *
   * Load order is registry order. A pack may publish every name not already
   * claimed by an *earlier* pack; a later declaration is reported with
   * `capability.conflict` and never reaches this pack's provider (SPEC §5.1).
   * Earlier packs keep publishing, so the rule is deterministic and does not
   * depend on which pack was rescanned last.
   */
  async loadSkills(state) {
    const parsed = state.parsed
    if (!this.ctx.skills) {
      state.diagnostics.push({ code: 'capability.unsupported', severity: 'error', message: 'skills: the skills service is unavailable' })
      return
    }
    let discovered
    try {
      discovered = await discoverSkills(parsed.capabilities.skills.paths)
    } catch (error) {
      state.diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `skills: ${asError(error).message}` })
      return
    }
    state.diagnostics.push(...discovered.diagnostics)

    const names = [...new Set(discovered.skills.map((skill) => skill.name))]
    const conflicts = this.skillConflictsFor(state, names)
    state.skillExclusions = conflicts
    for (const conflict of conflicts.values()) {
      state.diagnostics.push({
        code: 'capability.conflict',
        severity: 'warning',
        message: `skill "${conflict.name}" is already provided by pack ${conflict.owner} (${conflict.ownerPath}); ` +
          `this pack's declaration is not loaded`,
      })
    }
    const published = names.filter((name) => !conflicts.has(name))

    try {
      const dispose = registerSkillProvider(this.ctx, {
        roots: parsed.capabilities.skills.paths,
        packId: parsed.id,
        excluded: new Set(conflicts.keys()),
        onDiagnostics: (entries) => {
          for (const entry of entries) this.ctx.logger?.warn?.(`dspack ${parsed.id}: ${entry.message}`)
        },
      })
      state.disposers.push(dispose)
      state.skillNames = new Set(published)
      state.counts.skills = published.length
    } catch (error) {
      state.diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `skills: ${asError(error).message}` })
    }
  }

  /**
   * Names claimed by earlier-loaded packs.
   *
   * @returns `Map<name, { name, owner, ownerPath }>` for names this pack
   *   must not publish
   */
  skillConflictsFor(state, names) {
    const ordered = [...this.states.values()]
    const index = ordered.indexOf(state)
    const owners = new Map()
    for (let cursor = 0; cursor < index; cursor += 1) {
      const other = ordered[cursor]
      if (other.record.enabled === false) continue
      if (other.skillNames === undefined) continue
      for (const name of other.skillNames) {
        if (owners.has(name)) continue
        owners.set(name, { packId: other.record.id, path: other.record.path })
      }
    }
    const resolved = resolveSkillConflicts(state.record.id, names, owners)
    const conflicts = new Map()
    for (const conflict of resolved.conflicts) {
      conflicts.set(conflict.name, {
        name: conflict.name,
        owner: conflict.owner,
        ownerPath: conflict.ownerPath,
      })
    }
    return conflicts
  }

  async loadMcp(state) {
    const parsed = state.parsed
    const auth = state.record.capabilities
    const file = parsed.capabilities.mcp.paths[0]
    if (file === undefined) return
    let config
    try {
      config = await parseMcpConfig(file, parsed.root, parsed.id)
    } catch (error) {
      state.diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `mcp: ${asError(error).message}` })
      return
    }
    state.diagnostics.push(...config.diagnostics)
    const authorized = config.servers.filter((server) => auth[server.trust] === true)
    const skipped = config.servers.filter((server) => auth[server.trust] !== true)
    for (const server of skipped) {
      state.diagnostics.push({
        code: 'capability.unsupported',
        severity: 'info',
        message: `mcp server "${server.name}" (${server.transport}) is not authorized; skipped`,
      })
    }
    if (authorized.length === 0) return
    try {
      const mounted = await mountMcpServers(this.ctx, authorized)
      state.mcpFibers.push(...mounted.fibers)
      state.mcpServers.push(...mounted.servers)
      state.counts.mcpServers = mounted.servers.length
      state.diagnostics.push(...mounted.diagnostics)
    } catch (error) {
      state.diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `mcp: ${asError(error).message}` })
    }
  }

  async loadAgents(state) {
    const parsed = state.parsed
    let discovered
    try {
      discovered = await discoverAgents(parsed.capabilities.agents.paths, parsed.id)
    } catch (error) {
      state.diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `agents: ${asError(error).message}` })
      return
    }
    state.diagnostics.push(...discovered.diagnostics)
    state.counts.agents = discovered.agents.length
    state.agentDefinitions = discovered.agents
    for (const definition of discovered.agents) {
      if (definition.expose !== 'session') continue
      try {
        const preset = buildSessionPreset(definition, {
          packId: parsed.id,
          mcpTools: this.mcpToolNamesFor(state),
        })
        const unregister = await this.ctx.agentPresets.register(preset)
        state.disposers.push(unregister)
        // `register` settles even when activation failed; read the roster
        // entry so a broken preset becomes a visible diagnostic.
        const settled = await this.ctx.agentPresets.resolve(preset.id).catch(() => undefined)
        if (settled?.broken !== undefined) {
          state.diagnostics.push({
            code: 'agent.invalid',
            severity: 'error',
            message: `agent "${definition.name}": preset ${preset.id} failed to activate: ${settled.broken}`,
          })
        }
      } catch (error) {
        state.diagnostics.push({
          code: 'agent.invalid',
          severity: 'error',
          message: `agent "${definition.name}": preset registration failed: ${asError(error).message}`,
        })
      }
    }
  }

  async loadCommands(state) {
    const parsed = state.parsed
    let discovered
    try {
      discovered = await discoverCommands(parsed.capabilities.commands.paths)
    } catch (error) {
      state.diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `commands: ${asError(error).message}` })
      return
    }
    state.diagnostics.push(...discovered.diagnostics)
    state.counts.commands = discovered.commands.length
    state.commandNames = discovered.commands.map((command) => command.name)
    if (!this.ctx.commands) {
      state.diagnostics.push({ code: 'capability.unsupported', severity: 'error', message: 'commands: the commands service is unavailable' })
      return
    }
    for (const command of discovered.commands) {
      const owner = this.commandOwner(command.name, parsed.id)
      if (owner !== undefined) {
        state.diagnostics.push({
          code: 'capability.conflict',
          severity: 'error',
          message: `command "${command.name}" is already provided by pack ${owner}; this declaration is not registered`,
        })
        continue
      }
      try {
        state.disposers.push(registerCommand(this.ctx, command, parsed.id))
      } catch (error) {
        state.diagnostics.push({
          code: 'command.invalid',
          severity: 'error',
          message: `command "${command.name}": ${asError(error).message}`,
        })
      }
    }
  }

  async loadHooks(state) {
    const parsed = state.parsed
    const file = parsed.capabilities.hooks.paths[0]
    if (file === undefined) return
    let config
    try {
      config = await parseHooksConfig(file, parsed.root)
    } catch (error) {
      state.diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `hooks: ${asError(error).message}` })
      return
    }
    state.diagnostics.push(...config.diagnostics)
    if (config.hooks.size === 0) return
    if (!this.ctx.subprocess) {
      state.diagnostics.push({ code: 'capability.unsupported', severity: 'error', message: 'hooks: the subprocess service is unavailable' })
      return
    }
    state.hookPack = { packId: parsed.id, root: parsed.root, hooks: config.hooks }
    let count = 0
    for (const entries of config.hooks.values()) count += entries.length
    state.counts.hooks = count
  }

  /** Unload one pack's registrations in reverse order. */
  async unloadPack(state) {
    for (const dispose of state.disposers.splice(0).reverse()) {
      try {
        await dispose?.()
      } catch (error) {
        this.ctx.logger?.warn?.(`dspack ${state.record.id}: unload step failed: ${asError(error).message}`)
      }
    }
    await disposeMcpFibers(state.mcpFibers.splice(0))
    state.mcpServers = []
    state.hookPack = undefined
    state.agentDefinitions = undefined
    state.skillNames = undefined
    state.commandNames = undefined
    state.skillExclusions = new Map()
    state.counts = { skills: 0, mcpServers: 0, agents: 0, commands: 0, hooks: 0 }
    for (const [childId, record] of [...this.childFibers]) {
      if (record?.packId !== state.record.id) continue
      this.childFibers.delete(childId)
      try {
        await record.fiber?.dispose?.()
      } catch {
        // the child agent owns its own disposal
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* indexes and tool surface                                           */
  /* ------------------------------------------------------------------ */

  /** Id ownership map used for conflict detection; `own` keeps its id. */
  idTable(own) {
    const table = new Map()
    for (const state of this.states.values()) {
      const owner = state.record.id === own ? undefined : state.record.path
      table.set(state.record.id, owner)
    }
    return table
  }

  /** Pack id already providing one command name, if any. */
  commandOwner(name, exceptPackId) {
    for (const state of this.states.values()) {
      if (state.record.id === exceptPackId || state.parsed === undefined) continue
      if (state.record.capabilities.commands !== true) continue
      if (state.parsed.capabilities.commands.enabled !== true) continue
      for (const root of state.parsed.capabilities.commands.paths) {
        const file = path.join(root, `${name}.md`)
        if (existsSync(file)) return state.record.id
      }
    }
    return undefined
  }

  /** MCP tool names belonging to one pack. */
  mcpToolNamesFor(state) {
    const tools = []
    for (const server of state.mcpServers) tools.push(...mcpToolNames(this.ctx, server.serverName))
    return tools
  }

  /** Rebuild the delegable-agent index from every loaded pack. */
  refreshAgentIndex() {
    const index = new Map()
    for (const state of this.states.values()) {
      const parsed = state.parsed
      if (parsed === undefined || state.record.enabled === false) continue
      if (state.record.capabilities.agents !== true) continue
      if (parsed.capabilities.agents.enabled !== true) continue
      const agents = this.loadedAgents(state)
      for (const definition of agents) {
        index.set(`${parsed.id}/${definition.name}`, {
          definition,
          packId: parsed.id,
          packName: parsed.name,
          state,
        })
      }
    }
    this.agentIndex = index
  }

  /** Re-read the agent declarations of one loaded pack without re-registering. */
  loadedAgents(state) {
    return state.agentDefinitions ?? []
  }

  /**
   * The hook entries one loaded pack contributes, flattened for display.
   *
   * @param state - one pack state
   * @returns `{ event, command, matcher? }` entries
   */
  loadedHooks(state) {
    const pack = state.hookPack
    if (pack === undefined) return []
    const entries = []
    for (const [event, list] of pack.hooks) {
      for (const entry of list) {
        entries.push({
          event,
          command: entry.command,
          ...(entry.matcher === undefined ? {} : { matcher: entry.matcher.source }),
        })
      }
    }
    return entries
  }

  /** Register the model-facing inspection and delegation tools. */
  registerInspectionTools() {
    for (const dispose of this.inspectionDisposers.splice(0).reverse()) {
      try {
        dispose()
      } catch {
        // already disposed
      }
    }
    const register = (definition) => {
      const dispose = this.ctx.tools.register(definition)
      this.inspectionDisposers.push(dispose)
    }
    try {
      register(listTool(this))
      register(statusTool(this))
      register(rescanTool(this))
    } catch (error) {
      this.ctx.logger?.error?.(`dspack: inspection tools failed to register: ${asError(error).message}`)
    }
    this.syncDelegationTools()
  }

  /** Keep the delegation tools in step with the delegable agent set. */
  syncDelegationTools() {
    const agents = [...this.agentIndex.values()].map((entry) => ({
      ref: `${entry.packId}/${entry.definition.name}`,
      expose: entry.definition.expose,
      description: entry.definition.description,
      packName: entry.packName,
    }))
    const description = delegateDescription(agents)
    const registered = this.delegationDisposers.length > 0
    if (this.delegateDescriptionText === description && registered === (agents.length > 0)) return
    for (const dispose of this.delegationDisposers.splice(0).reverse()) {
      try {
        dispose()
      } catch {
        // already disposed with the plugin fiber
      }
    }
    this.delegateDescriptionText = undefined
    if (agents.length === 0) {
      this.delegateDescriptionText = description
      return
    }
    const disposers = []
    try {
      disposers.push(this.ctx.tools.register(delegateTool(this, description)))
      disposers.push(this.ctx.tools.register(sendMessageTool(this)))
      disposers.push(this.ctx.tools.register(listConversationsTool(this)))
      this.delegationDisposers = disposers
      this.delegateDescriptionText = description
    } catch (error) {
      for (const dispose of disposers.reverse()) {
        try {
          dispose?.()
        } catch {
          // best-effort rollback of a partial registration
        }
      }
      this.ctx.logger?.error?.(`dspack: delegation tools failed to register: ${asError(error).message}`)
    }
  }

  /** Register the user-facing slash commands. */
  registerCommands() {
    if (!this.ctx.commands) return
    for (const dispose of this.commandDisposers.splice(0).reverse()) {
      try {
        dispose()
      } catch {
        // already disposed
      }
    }
    const add = (definition) => {
      try {
        this.commandDisposers.push(this.ctx.commands.register(definition))
      } catch (error) {
        this.ctx.logger?.error?.(`dspack: command /${definition.name} failed to register: ${asError(error).message}`)
      }
    }

    /** One operation per line of input, shared by every alias and the dispatcher. */
    const operations = {
      list: {
        description: 'List the registered dspack packs and their status.',
        hint: '',
        run: () => this.formatList(),
      },
      status: {
        description: 'Show one dspack pack in detail, including fingerprint drift.',
        hint: '<packId>',
        run: (raw, invocation) => {
          const id = unquote(raw)
          if (id === '') throw new Error('Usage: /dspack-status <packId>')
          return this.formatStatus(id)
        },
      },
      rescan: {
        description: 'Re-read one dspack pack, or every pack, from disk.',
        hint: '[packId]',
        run: (raw, invocation) => {
          const id = unquote(raw)
          return this.rescanPacks(id === '' ? undefined : id).then((result) => {
            if (result.packs.length === 0) return 'dspack · no packs registered, nothing to re-scan'
            const lines = ['dspack · re-scanned']
            for (const pack of result.packs) lines.push(`  ${pack.id}: ${pack.status}`)
            return lines.join('\n')
          })
        },
      },
      enable: {
        description: 'Enable a disabled dspack pack and load its capabilities again.',
        hint: '<packId>',
        run: async (raw) => {
          const id = unquote(raw)
          if (id === '') throw new Error('Usage: /dspack-enable <packId>')
          return (await this.setEnabled(id, true)).text
        },
      },
      disable: {
        description: 'Unload a dspack pack but keep its registration record; enable it again later.',
        hint: '<packId>',
        run: async (raw) => {
          const id = unquote(raw)
          if (id === '') throw new Error('Usage: /dspack-disable <packId>')
          return (await this.setEnabled(id, false)).text
        },
      },
      add: {
        description: 'Register (or re-authorize) a dspack pack directory and grant its capabilities.',
        hint: '<absolute path>',
        run: async (raw, invocation) => {
          const target = unquote(raw)
          if (target === '') throw new Error('Usage: /dspack-add <absolute path to a dspack pack>')
          const result = await this.addPack(target, { agent: invocation.agent })
          return result.text
        },
      },
      remove: {
        description: 'Unload a dspack pack and delete its registration record.',
        hint: '<packId>',
        run: async (raw, invocation) => {
          const id = unquote(raw)
          if (id === '') throw new Error('Usage: /dspack-remove <packId>')
          const result = await this.removePack(id, { agent: invocation.agent })
          return result.text
        },
      },
      delegate: {
        description: 'Run one dspack agent as a child session from this conversation.',
        hint: '<packId>/<name> <prompt>',
        run: async (raw, invocation) => {
          const trimmed = raw.trim()
          const split = trimmed.search(/\s/)
          const ref = split === -1 ? trimmed : trimmed.slice(0, split)
          const prompt = split === -1 ? '' : trimmed.slice(split + 1).trim()
          if (ref === '') throw new Error('Usage: /dspack-delegate <packId>/<name> <prompt>')
          if (prompt === '') throw new Error('dspack-delegate: the prompt must not be empty')
          const activation = await this.delegate(
            { agent: ref, prompt },
            { agent: invocation.agent, signal: new AbortController().signal },
          )
          return [
            `dspack · delegation accepted by ${activation.agent}`,
            `  child session: ${activation.subagentId}`,
            '  The child runs in its own session; its result arrives as a later message.',
          ].join('\n')
        },
      },
      help: {
        description: 'Show the dspack command reference.',
        hint: '',
        run: () => this.formatHelp(),
      },
    }

    /** Run one operation and map failures to a stable error result. */
    const handlerFor = (operation, name) => async (invocation) => {
      try {
        const text = await operation.run(invocation.rawInput ?? '', invocation)
        return { kind: 'success', text: `dspack · /${name}\n${text}` }
      } catch (error) {
        return { kind: 'error', text: `dspack · /${name}\n${asError(error).message}` }
      }
    }

    // Human-facing names use hyphens only. The underscore spelling belongs to
    // the model-facing tools (`dspack_list`), which never appear in the `/`
    // menu: one surface per audience, no aliases across the boundary.
    const aliases = [
      { name: 'dspack-list', operation: 'list' },
      { name: 'dspack-status', operation: 'status' },
      { name: 'dspack-rescan', operation: 'rescan' },
      { name: 'dspack-enable', operation: 'enable' },
      { name: 'dspack-disable', operation: 'disable' },
      { name: 'dspack-add', operation: 'add' },
      { name: 'dspack-remove', operation: 'remove' },
      { name: 'dspack-delegate', operation: 'delegate' },
    ]
    for (const { name, operation: operationName } of aliases) {
      const operation = operations[operationName]
      add({
        name,
        description: operation.description,
        ...(operation.hint === '' ? {} : { input: { hint: operation.hint } }),
        handler: handlerFor(operation, name),
      })
    }
    // `/dspack` dispatches every operation, so one entry reaches everything.
    add({
      name: 'dspack',
      description: 'dspack packs: list, status, rescan, enable, disable, add, remove, delegate. `/dspack help` for the reference.',
      input: { hint: '[list|status|rescan|enable|disable|add|remove|delegate|help] [args]' },
      handler: async (invocation) => {
        const raw = String(invocation.rawInput ?? '').trim()
        if (raw === '') return { kind: 'success', text: `dspack · /dspack\n${this.formatList()}` }
        const split = raw.search(/\s/)
        const verb = (split === -1 ? raw : raw.slice(0, split)).toLowerCase().replace(/_/g, '-')
        const rest = split === -1 ? '' : raw.slice(split + 1)
        const operation = operations[verb]
        if (operation === undefined) {
          return { kind: 'error', text: `dspack · /dspack\nunknown subcommand "${verb}".\n${this.formatHelp()}` }
        }
        return handlerFor(operation, `dspack ${verb}`)({ ...invocation, rawInput: rest })
      },
    })
  }

  /** `/dspack help` reference text. */
  formatHelp() {
    return [
      'dspack command reference (commands use hyphens; model tools use underscores)',
      '',
      '  /dspack                        list registered packs',
      '  /dspack list                   same as above',
      '  /dspack status <packId>        one pack in detail, including trust drift',
      '  /dspack rescan [packId]        reload one pack, or all of them',
      '  /dspack enable <packId>        load a disabled pack again',
      '  /dspack disable <packId>       unload a pack but keep its record and grants',
      '  /dspack add <absolute path>    inspect a pack, ask for trust, register it',
      '  /dspack remove <packId>        confirm, unload and forget a pack',
      '  /dspack delegate <packId>/<name> <prompt>',
      '                                 run a dspack agent as a child session',
      '  /dspack help                   this reference',
      '',
      'Short forms: /dspack-list  /dspack-status  /dspack-rescan  /dspack-enable',
      '             /dspack-disable  /dspack-add  /dspack-remove  /dspack-delegate',
      '',
      'Where <packId> comes from:  /dspack list',
      'Where <name> comes from:    /dspack status <packId>  → the "agent:" lines',
      'The model sees the same state through dspack_list / dspack_status /',
      'dspack_rescan / dspack_delegate; only a human can add, remove or grant trust.',
    ].join('\n')
  }

  /** `/dspack status <packId>` text. */
  formatStatus(id) {
    const state = this.states.get(id)
    if (state === undefined) {
      const known = [...this.states.keys()].sort()
      throw new Error(`no dspack pack with id "${id}"${known.length === 0 ? ' (no packs registered)' : `; known: ${known.join(', ')}`}`)
    }
    const detail = this.detail(state)
    const lines = [
      `${detail.id}  [${detail.status}]  ${detail.name}`,
      `  path: ${detail.path}`,
      ...(detail.icon === undefined
        ? []
        : [`  icon: ${detail.icon.path ?? detail.icon.declared} (${detail.icon.exists ? 'present' : 'missing'})`]),
      `  enabled: ${detail.enabled}`,
      `  granted: ${TRUST_KEYS.filter((key) => detail.capabilities[key] === true).join(', ') || '(none)'}`,
      `  loaded: ${detail.counts.skills} skills, ${detail.counts.mcpServers} MCP servers, ${detail.counts.agents} agents, ${detail.counts.commands} commands, ${detail.counts.hooks} hooks`,
      `  trust: ${detail.trust.fingerprint ?? '(none)'}`,
      `  current: ${detail.trust.currentFingerprint ?? '(unknown)'}`,
      `  granted at: ${detail.trust.grantedAt ?? '(never)'} by ${detail.trust.grantedBy ?? '(unknown)'}`,
    ]
    if (Array.isArray(detail.drift) && detail.drift.length > 0) {
      lines.push('  drifted files:')
      for (const file of detail.drift) lines.push(`    - ${file}`)
    }
    for (const skill of detail.skills) lines.push(`  skill: ${skill}`)
    for (const server of detail.mcpServers) lines.push(`  mcp: ${server.name} [${server.transport}] serverName=${server.serverName}`)
    for (const agent of detail.agents) lines.push(`  agent: ${agent.name} (${agent.expose}) tools: ${agent.tools.join(', ')}`)
    for (const command of detail.commands) lines.push(`  command: /${command}`)
    for (const hook of detail.hooks) lines.push(`  hook: ${hook.event}: ${hook.command}`)
    for (const entry of detail.diagnostics) lines.push(`  ${entry.severity}: ${entry.code}: ${entry.message}`)
    return lines.join('\n')
  }

  /** Push the current hook-capable packs into the hook runtime. */
  refreshHooks() {
    this.hookRuntime.setPacks(
      [...this.states.values()].filter((state) => state.hookPack !== undefined).map((state) => state.hookPack),
    )
  }

  /* ------------------------------------------------------------------ */
  /* child agent injection (expose: subagent)                           */
  /* ------------------------------------------------------------------ */

  installChildInjection() {
    this.ctx.on('agent/created', async ({ agent, source }) => {
      const pending = this.pendingChildren.get(String(agent.id))
      if (pending !== undefined) {
        this.pendingChildren.delete(String(agent.id))
        try {
          this.injectChild(pending, agent)
        } catch (error) {
          this.ctx.logger?.warn?.(`dspack: failed to shape child agent: ${asError(error).message}`)
        }
        return
      }
      // A finished dspack child is normally released from memory; sending it
      // another message makes DSH cold-resume its persisted Session. That
      // emits a fresh `agent/created` with source `resume`, and the new live
      // context needs the same dspack instructions/tool scope as the first
      // one. Preset-backed `session` agents are assembled by DSH itself.
      if (source !== 'resume') return
      const resumed = this.resumedChildEntry(agent)
      if (resumed === undefined) return
      try {
        this.injectChild(resumed, agent)
      } catch (error) {
        this.ctx.logger?.warn?.(`dspack: failed to shape child agent: ${asError(error).message}`)
      }
    })
    this.ctx.on('agent/disposed', ({ agent }) => {
      this.pendingChildren.delete(String(agent.id))
      this.childFibers.delete(String(agent.id))
    })
  }

  /**
   * Rebuild the injection record for a cold-resumed `expose: subagent` child.
   *
   * The descriptor label is the dspack agent ref recorded at creation, so it
   * identifies the child without remembering this process's `delegate()`
   * calls. A child created from an `expose: session` agent carries that
   * agent's own preset id in the session header and is restored by DSH;
   * injecting the subagent instructions would duplicate its persona. A
   * subagent-exposed child also records a preset id (the parent's), so the
   * test is equality with the agent's own preset id, not mere presence.
   *
   * @param agent the live Agent announced by `agent/created`
   * @returns pending-child record, or undefined when it is not a dspack child
   */
  resumedChildEntry(agent) {
    const header = agent?.session?.header
    let identity
    try {
      const fromGet = typeof this.ctx.get === 'function' ? this.ctx.get('sessionProjections') : undefined
      const projections = fromGet ?? this.ctx.sessionProjections
      if (projections === undefined || typeof projections.getProjections !== 'function') return undefined
      identity = projections.getProjections(agent.session, ['subagent'])?.values?.subagent
    } catch (error) {
      this.ctx.logger?.warn?.(`dspack: could not identify a resumed child: ${asError(error).message}`)
      return undefined
    }
    if (identity === null || identity === undefined || identity.mode !== 'continuable') return undefined
    if (typeof identity.label !== 'string') return undefined
    const entry = this.agentIndex.get(identity.label)
    if (entry === undefined) return undefined
    if (header?.agentPreset === `${entry.packId}.${entry.definition.name}`) return undefined
    return {
      definition: entry.definition,
      packId: entry.packId,
      mcpTools: this.mcpToolNamesFor(entry.state),
    }
  }

  injectChild(pending, agent) {
    const { definition, packId } = pending
    const fiber = agent.ctx.inject(['tools', 'systemPrompt'], (childCtx) => {
      childCtx.systemPrompt.section({
        name: `dspack:${packId}:${definition.name}`,
        order: 1,
        text: definition.instructions,
      })
      if (!definition.toolsListed) return
      const allow = [...selectedToolNames(definition)]
      if (definition.tools.has('mcp')) allow.push(...pending.mcpTools)
      const restrictable = allow.filter((name) => {
        try {
          return childCtx.tools.get(name, agent) !== undefined
        } catch {
          return false
        }
      })
      if (restrictable.length > 0) {
        try {
          childCtx.tools.restrict({ allow: restrictable })
        } catch (error) {
          this.ctx.logger?.warn?.(`dspack: could not restrict tools for ${packId}/${definition.name}: ${asError(error).message}`)
        }
      }
      // A restriction never filters the scope's OWN layer, and the delegation
      // tools this Harness installs per agent live exactly there. A guard is
      // the only mechanism that also covers them, and it keeps a dspack child
      // from delegating further.
      const delegationNames = new Set(['subagent', 'subagent_fork', 'workflow', 'dspack_delegate'])
      childCtx.tools.guard((execution) => {
        if (!delegationNames.has(execution.name)) return undefined
        return `dspack agent "${packId}/${definition.name}" may not delegate`
      })
    })
    this.childFibers.set(String(agent.id), { fiber, packId })
  }

  /* ------------------------------------------------------------------ */
  /* delegation                                                         */
  /* ------------------------------------------------------------------ */

  /** `dspack_delegate` execution. */
  async delegate(args, exec) {
    const ref = String(args?.agent ?? '').trim()
    const prompt = String(args?.prompt ?? '')
    if (ref === '') throw new Error('dspack_delegate: "agent" is required (<packId>/<name>)')
    if (prompt.trim() === '') throw new Error('dspack_delegate: "prompt" is required')
    const entry = this.agentIndex.get(ref)
    if (entry === undefined) {
      const available = [...this.agentIndex.keys()].sort().join(', ')
      throw new Error(`dspack_delegate: unknown agent "${ref}"; available: ${available || '(none)'}`)
    }
    const parent = exec.agent
    if (parent === undefined) throw new Error('dspack_delegate: requires a calling agent')
    if (!this.ctx.subagents) throw new Error('dspack_delegate: the subagents service is unavailable')

    const { definition, packId, state } = entry
    const childId = randomUUID()
    if (definition.expose === 'subagent') {
      this.pendingChildren.set(childId, {
        definition,
        packId,
        mcpTools: this.mcpToolNamesFor(state),
      })
    }
    try {
      // 0.3.0 flattened the activation spec: task fields (prompt, parent,
      // maxDepth, agentPreset, agentOptions) now sit beside `provider`,
      // `label`, `signal` and `delivery` instead of inside `request`.
      const activation = await this.ctx.subagents.startActivation({
        provider: 'spawn',
        label: `${packId}/${definition.name}`,
        childId,
        prompt: [{ type: 'text', text: prompt }],
        parent,
        maxDepth: 1,
        ...(definition.expose === 'session' ? { agentPreset: `${packId}.${definition.name}` } : {}),
        ...(definition.model === undefined ? {} : { agentOptions: definition.model }),
        signal: exec.signal,
        delivery: 'parent',
      })
      return {
        subagentId: String(activation.childId),
        agent: ref,
        status: 'accepted',
      }
    } catch (error) {
      this.pendingChildren.delete(childId)
      throw error
    }
  }

  /**
   * `dspack_send_message` execution: continue one existing dspack conversation.
   *
   * The target is verified against the calling agent's own subagent catalog
   * before any message is admitted: it must be a continuable child of this
   * session created with the same dspack agent ref. DSH's `sendMessage` then
   * owns delivery, authorization, cold resume and completion notification.
   *
   * @param args `{ agent, subagentId, message }`
   * @param exec tool execution context carrying the calling agent and signal
   * @returns `{ subagentId, agent, status: 'accepted', messageId }`
   */
  async sendMessage(args, exec) {
    const ref = String(args?.agent ?? '').trim()
    const targetId = String(args?.subagentId ?? '').trim()
    const message = String(args?.message ?? '')
    if (ref === '') throw new Error('dspack_send_message: "agent" is required (<packId>/<name>)')
    if (targetId === '') throw new Error('dspack_send_message: "subagentId" is required')
    if (message.trim() === '') throw new Error('dspack_send_message: "message" is required')
    const entry = this.agentIndex.get(ref)
    if (entry === undefined) {
      const available = [...this.agentIndex.keys()].sort().join(', ')
      throw new Error(`dspack_send_message: unknown agent "${ref}"; available: ${available || '(none)'}`)
    }
    const parent = exec.agent
    if (parent === undefined) throw new Error('dspack_send_message: requires a calling agent')
    if (!this.ctx.subagents) throw new Error('dspack_send_message: the subagents service is unavailable')
    if (typeof this.ctx.subagents.listDescendants !== 'function') {
      throw new Error('dspack_send_message: this subagents service cannot list conversations (listDescendants is unavailable)')
    }
    const signal = exec.signal ?? new AbortController().signal
    const rows = await this.ctx.subagents.listDescendants(parent.id, signal)
    const row = rows.find((candidate) => candidate?.kind === 'child' && String(candidate.id) === targetId)
    if (row === undefined) {
      throw new Error(
        `dspack_send_message: conversation "${targetId}" was not found under this session; use dspack_list_conversations to see the available ids`,
      )
    }
    if (row.mode !== 'continuable') {
      throw new Error(`dspack_send_message: conversation "${targetId}" is not a continuable conversation`)
    }
    if (row.label !== ref) {
      const owner = typeof row.label === 'string' ? `"${row.label}"` : 'another agent'
      throw new Error(`dspack_send_message: conversation "${targetId}" belongs to ${owner}, not "${ref}"`)
    }
    const messageId = await this.ctx.subagents.sendMessage(parent, targetId, [{ type: 'text', text: message }], { signal })
    return {
      subagentId: targetId,
      agent: ref,
      status: 'accepted',
      messageId: String(messageId),
    }
  }

  /**
   * `dspack_list_conversations` execution.
   *
   * Reads the calling agent's DSH subagent catalog and keeps only continuable
   * children whose label is a dspack agent that is still loaded. Nothing is
   * resumed or created by listing.
   *
   * @param args `{ agent?, limit? }`
   * @param exec tool execution context carrying the calling agent and signal
   * @returns `{ conversations, total }` in DSH catalog order
   */
  async listConversations(args, exec) {
    const parent = exec.agent
    if (parent === undefined) throw new Error('dspack_list_conversations: requires a calling agent')
    if (!this.ctx.subagents) throw new Error('dspack_list_conversations: the subagents service is unavailable')
    if (typeof this.ctx.subagents.listDescendants !== 'function') {
      throw new Error('dspack_list_conversations: this subagents service cannot list conversations (listDescendants is unavailable)')
    }
    const ref = String(args?.agent ?? '').trim()
    if (ref !== '' && !this.agentIndex.has(ref)) {
      const available = [...this.agentIndex.keys()].sort().join(', ')
      throw new Error(`dspack_list_conversations: unknown agent "${ref}"; available: ${available || '(none)'}`)
    }
    const requestedLimit = Number(args?.limit)
    const limit = Number.isFinite(requestedLimit) && requestedLimit > 0 ? Math.floor(requestedLimit) : 50
    const signal = exec.signal ?? new AbortController().signal
    const rows = await this.ctx.subagents.listDescendants(parent.id, signal)
    const conversations = []
    let total = 0
    for (const row of rows) {
      if (row?.kind !== 'child' || row.mode !== 'continuable' || typeof row.label !== 'string') continue
      if (!this.agentIndex.has(row.label)) continue
      if (ref !== '' && row.label !== ref) continue
      total += 1
      if (conversations.length >= limit) continue
      conversations.push({
        subagentId: String(row.id),
        agent: row.label,
        ...(typeof row.name === 'string' && row.name !== '' ? { name: row.name } : {}),
        activity: row.activity === 'running' ? 'running' : 'inactive',
      })
    }
    return { conversations, total }
  }

  /* ------------------------------------------------------------------ */
  /* user-facing operations                                             */
  /* ------------------------------------------------------------------ */

  /** `/dspack-add <path>`: inspect, ask for trust, register and load. */
  async addPack(rawPath, { agent, signal } = {}) {
    if (agent === undefined) throw new Error('registration requires a live root agent')
    const requested = path.resolve(rawPath)
    if (!existsSync(requested)) throw new Error(`path does not exist: ${requested}`)
    if (!(await isDirectory(requested))) throw new Error(`not a directory: ${requested}`)
    // Compare and parse the real path: a Windows 8.3 short name or a symlink
    // otherwise looks like a different directory from its own registration.
    const absolute = await resolveInside(requested, '.')
    if (absolute === undefined) throw new Error(`path cannot be resolved: ${requested}`)

    const existing = [...this.states.values()].find((state) => samePath(state.record.path, absolute))
    const existingIds = this.idTable(existing?.record.id)
    const parsed = await parsePack(absolute, { existingIds })

    // SPEC §6.3 step 7: re-adding an existing pack shows what changed and
    // re-collects the grant. Build that diff before asking, so the dialog
    // carries it.
    let diffText
    let previousCapabilities
    if (existing !== undefined) {
      const [previousSurface, nextSurface] = await Promise.all([
        this.surfaceOf(existing),
        collectSurface(parsed),
      ])
      diffText = formatSurfaceDiff(diffSurfaces(previousSurface, nextSurface))
      previousCapabilities = { ...existing.record.capabilities }
    }
    const preview = await this.previewText(parsed)
    const detail = [
      preview,
      diffText,
      previousCapabilities === undefined
        ? undefined
        : `Currently granted: ${TRUST_KEYS.filter((key) => previousCapabilities[key] === true).join(', ') || '(none)'}`,
    ].filter((entry) => typeof entry === 'string' && entry !== '').join('\n\n')
    // Deliberately no submit signal: the trust question is a user interaction
    // that outlives the command's own request, and binding it to that signal
    // aborts the dialog the moment the submit transaction settles.
    const granted = await this.askCapabilities(parsed, detail, {
      agent,
      defaults: previousCapabilities === undefined
        ? undefined
        : TRUST_KEYS.filter((key) => previousCapabilities[key] === true),
    })

    return this.applyPack(parsed, granted, { existing, previousCapabilities, diffText })
  }

  /**
   * Register (or re-register) one already-parsed pack with an explicit grant.
   *
   * Shared by the command path (`addPack`, which asks the trust question) and
   * the Web panel path (`registerPack`, where the dialog collected the grant).
   * Unloading anything the new record displaces, persisting, and refreshing the
   * derived surfaces live here so the two entry points cannot diverge.
   *
   * @param parsed parsed pack
   * @param granted capability grant map
   * @param context previous state, diff text, and who granted trust
   * @returns `{ id, status, text }`
   */
  async applyPack(parsed, granted, { existing, previousCapabilities, diffText, grantedBy = 'user' } = {}) {
    const previous = this.states.get(parsed.id)
    if (previous !== undefined && existing !== undefined && previous !== existing) {
      await this.unloadPack(previous)
      this.states.delete(previous.record.id)
    }
    if (existing !== undefined && existing.record.id !== parsed.id) {
      await this.unloadPack(existing)
      this.states.delete(existing.record.id)
    }
    const state = this.states.get(parsed.id) ?? new PackState({
      id: parsed.id,
      name: parsed.name,
      path: normalizePath(parsed.root),
      enabled: true,
      capabilities: { ...granted },
      trust: {},
    })
    state.record = {
      id: parsed.id,
      name: parsed.name,
      path: normalizePath(parsed.root),
      enabled: true,
      capabilities: { ...granted },
      trust: {
        fingerprint: parsed.fingerprint,
        files: parsed.files,
        grantedAt: new Date().toISOString(),
        grantedBy,
      },
    }
    this.states.set(parsed.id, state)
    await this.reconcile(state)
    await this.persist()
    this.refreshAgentIndex()
    this.syncDelegationTools()
    this.refreshHooks()
    return {
      id: parsed.id,
      status: state.status,
      text: this.registrationText(state, existing !== undefined, {
        previousCapabilities,
        diffText,
      }),
    }
  }

  /**
   * Inspect one pack directory without registering it.
   *
   * This is what the Web panel's add dialog shows before the human picks a
   * grant: the same preview text the trust question carries, plus the defaults
   * that dialog should start from.
   *
   * @param rawPath pack directory
   * @returns `{ id, name, path, fingerprint, preview, diff, registered, defaults, idConflict }`
   */
  async inspectPack(rawPath) {
    const requested = path.resolve(String(rawPath ?? ''))
    if (!existsSync(requested)) throw new Error(`path does not exist: ${requested}`)
    if (!(await isDirectory(requested))) throw new Error(`not a directory: ${requested}`)
    const absolute = await resolveInside(requested, '.')
    if (absolute === undefined) throw new Error(`path cannot be resolved: ${requested}`)
    const existing = [...this.states.values()].find((state) => samePath(state.record.path, absolute))
    const parsed = await parsePack(absolute, { existingIds: this.idTable(existing?.record.id) })
    let diffText
    let defaults = DEFAULT_GRANTED
    if (existing !== undefined) {
      const [previousSurface, nextSurface] = await Promise.all([this.surfaceOf(existing), collectSurface(parsed)])
      diffText = formatSurfaceDiff(diffSurfaces(previousSurface, nextSurface))
      defaults = TRUST_KEYS.filter((key) => existing.record.capabilities[key] === true)
    }
    const occupied = [...this.states.values()].find((state) => state.record.id === parsed.id && state !== existing)
    return {
      id: parsed.id,
      name: parsed.name,
      path: normalizePath(parsed.root),
      fingerprint: parsed.fingerprint,
      preview: await this.previewText(parsed),
      diff: diffText,
      registered: existing !== undefined,
      defaults: [...defaults],
      idConflict: occupied === undefined ? null : normalizePath(occupied.record.path),
    }
  }

  /**
   * Register one pack with a grant the caller already collected (`/dspack add`,
   * or the Web panel dialog).
   *
   * An unknown or empty capability list falls back to the safe default set, or
   * to the existing grant when the pack is already registered — the same rule
   * the trust question applies to an empty selection.
   *
   * @param rawPath pack directory
   * @param capabilities granted capability names
   * @returns `{ id, status, text }`
   */
  async registerPack(rawPath, capabilities) {
    const requested = path.resolve(String(rawPath ?? ''))
    if (!existsSync(requested)) throw new Error(`path does not exist: ${requested}`)
    if (!(await isDirectory(requested))) throw new Error(`not a directory: ${requested}`)
    const absolute = await resolveInside(requested, '.')
    if (absolute === undefined) throw new Error(`path cannot be resolved: ${requested}`)
    const existing = [...this.states.values()].find((state) => samePath(state.record.path, absolute))
    const parsed = await parsePack(absolute, { existingIds: this.idTable(existing?.record.id) })
    const fallback = existing === undefined
      ? DEFAULT_GRANTED
      : TRUST_KEYS.filter((key) => existing.record.capabilities[key] === true)
    const wanted = Array.isArray(capabilities)
      ? TRUST_KEYS.filter((key) => capabilities.includes(key))
      : fallback
    const effective = wanted.length === 0 ? fallback : wanted
    const granted = {}
    for (const key of TRUST_KEYS) granted[key] = effective.includes(key)
    let diffText
    let previousCapabilities
    if (existing !== undefined) {
      const [previousSurface, nextSurface] = await Promise.all([this.surfaceOf(existing), collectSurface(parsed)])
      diffText = formatSurfaceDiff(diffSurfaces(previousSurface, nextSurface))
      previousCapabilities = { ...existing.record.capabilities }
    }
    return this.applyPack(parsed, granted, { existing, previousCapabilities, diffText, grantedBy: 'web-panel' })
  }

  /**
   * The declared surface of an already registered pack, for the re-add diff.
   * Prefers the last parsed state; falls back to a quiet re-parse so a pack
   * that was never successfully parsed still produces a meaningful diff.
   */
  async surfaceOf(state) {
    if (state.surface !== undefined) return state.surface
    if (state.parsed !== undefined) {
      try {
        return await collectSurface(state.parsed)
      } catch {
        return undefined
      }
    }
    if (!existsSync(state.record.path) || !(await isDirectory(state.record.path))) return undefined
    try {
      const parsed = await parsePack(state.record.path, { existingIds: this.idTable(state.record.id) })
      return await collectSurface(parsed)
    } catch {
      return undefined
    }
  }

  /** `/dspack-remove <packId>`: confirm, unload and forget. */
  async removePack(id, { agent, signal } = {}) {
    const state = this.states.get(id)
    if (state === undefined) throw new Error(`no dspack pack with id "${id}"`)
    if (agent === undefined) throw new Error('removal requires a live root agent')
    const answer = await this.ctx.userQuestions.ask({
      questions: [{
        id: 'confirm',
        header: 'dspack',
        question: `Unload pack "${id}" and delete its registration record?`,
        detail: `Path: ${state.record.path}\nIts skills, MCP servers, agent presets, commands and hooks will be removed.`,
        options: [
          { label: 'Remove', description: 'Unload every registered capability and delete the record.' },
          { label: 'Keep', description: 'Leave the pack registered and loaded.' },
        ],
      }],
      agent,
    })
    const selected = answer?.answers?.find((item) => item.id === 'confirm')?.selected ?? []
    if (selected[0] !== 'Remove') return { id, removed: false, text: `kept ${id} — nothing was unloaded or deleted.` }
    return this.forgetPack(id)
  }

  /**
   * Unload one pack and delete its record without asking anything.
   *
   * `/dspack-remove` asks the user question first; the Web panel's remove dialog
   * is that confirmation. Both end here so unload and persistence stay one path.
   *
   * @param id registered pack id
   * @returns `{ id, removed, text }`
   */
  async forgetPack(id) {
    const state = this.states.get(id)
    if (state === undefined) throw new Error(`no dspack pack with id "${id}"`)
    await this.unloadPack(state)
    this.states.delete(id)
    await this.persist()
    this.refreshAgentIndex()
    this.syncDelegationTools()
    this.refreshHooks()
    return { id, removed: true, text: `removed ${id} — its skills, MCP servers, presets, commands and hooks are gone.` }
  }

  /**
   * Enable or disable one registered pack without deleting its record.
   *
   * Disabling unloads every registered capability immediately and keeps the
   * record (with `enabled: false`), so the pack's trust grants and fingerprint
   * survive a restart. Enabling re-runs the normal reconciliation.
   *
   * @param id registered pack id
   * @param enabled next `enabled` flag
   */
  async setEnabled(id, enabled) {
    const state = this.states.get(String(id ?? ''))
    if (state === undefined) throw new Error(`no dspack pack with id "${id}"`)
    const next = enabled === true
    const already = next
      ? state.record.enabled === true && state.status !== 'disabled'
      : state.record.enabled === false && state.status === 'disabled'
    if (already) {
      return {
        id: state.record.id,
        enabled: next,
        changed: false,
        status: state.status,
        text: `${state.record.id} is already ${next ? 'enabled' : 'disabled'}  [${state.status}]`,
      }
    }
    state.record.enabled = next
    if (next) {
      await this.reconcile(state)
    } else {
      await this.unloadPack(state)
      state.parsed = undefined
      state.drift = undefined
      state.status = 'disabled'
      state.diagnostics = [{
        code: 'pack.disabled',
        severity: 'info',
        message: 'pack is disabled; its skills, MCP servers, agents, commands and hooks are unloaded',
      }]
    }
    await this.persist()
    this.refreshAgentIndex()
    this.syncDelegationTools()
    this.refreshHooks()
    return {
      id: state.record.id,
      enabled: next,
      changed: true,
      status: state.status,
      text: next
        ? `enabled ${state.record.id}  [${state.status}]\n  loaded: ${this.countLine(state)}`
        : `disabled ${state.record.id} — every capability is unloaded; the record and its trust grants are kept.`,
    }
  }

  /** One-line loaded-count summary shared by the enable/disable result. */
  countLine(state) {
    const counts = state.counts
    return `${counts.skills} skills, ${counts.mcpServers} MCP servers, ${counts.agents} agents, ${counts.commands} commands, ${counts.hooks} hooks`
  }

  /** `dspack_rescan` / `/dspack-rescan`. */
  async rescanPacks(id) {
    let targets
    if (id === undefined) targets = [...this.states.values()]
    else {
      const state = this.states.get(id)
      if (state === undefined) throw new Error(`no dspack pack with id "${id}"`)
      targets = [state]
    }
    for (const state of targets) {
      await this.reconcile(state)
    }
    this.refreshAgentIndex()
    this.syncDelegationTools()
    this.refreshHooks()
    return { packs: targets.map((state) => this.summary(state)) }
  }

  /** `dspack_list`. */
  listPacks(limit) {
    const states = [...this.states.values()]
    const capped = Number.isFinite(limit) && limit > 0 ? states.slice(0, Math.floor(limit)) : states
    return { packs: capped.map((state) => this.summary(state)), total: states.length }
  }

  /** `dspack_status`. */
  packStatus(id) {
    const state = this.states.get(String(id ?? ''))
    if (state === undefined) throw new Error(`no dspack pack with id "${id}"`)
    return { pack: this.detail(state) }
  }

  /* ------------------------------------------------------------------ */
  /* rendering                                                          */
  /* ------------------------------------------------------------------ */

  summary(state) {
    return {
      id: state.record.id,
      name: state.record.name,
      path: state.record.path,
      enabled: state.record.enabled,
      status: state.status,
      icon: state.parsed?.icon,
      capabilities: { ...state.record.capabilities },
      counts: { ...state.counts },
      diagnostics: state.diagnostics.map((entry) => ({ code: entry.code, severity: entry.severity, message: entry.message })),
    }
  }

  detail(state) {
    const parsed = state.parsed
    return {
      id: state.record.id,
      name: state.record.name,
      path: state.record.path,
      enabled: state.record.enabled,
      status: state.status,
      icon: parsed?.icon,
      capabilities: { ...state.record.capabilities },
      trust: {
        fingerprint: state.record.trust.fingerprint,
        grantedAt: state.record.trust.grantedAt,
        grantedBy: state.record.trust.grantedBy,
        currentFingerprint: parsed?.fingerprint,
      },
      drift: state.drift,
      counts: { ...state.counts },
      skills: state.skillNames === undefined ? [] : [...state.skillNames].sort(),
      commands: state.commandNames === undefined ? [] : [...state.commandNames].sort(),
      hooks: this.loadedHooks(state),
      manifest: parsed === undefined ? undefined : {
        schemaVersion: parsed.nativeManifest?.schemaVersion,
        title: parsed.name,
        description: parsed.meta?.description,
        capabilities: Object.fromEntries(
          Object.entries(parsed.capabilities).map(([key, value]) => [key, { enabled: value.enabled, paths: value.paths.map((entry) => normalizePath(entry)) }]),
        ),
        trustFiles: parsed.trustFiles.map((entry) => normalizePath(entry)),
      },
      mcpServers: state.mcpServers.map((server) => ({ name: server.name, serverName: server.serverName, transport: server.transport })),
      agents: this.loadedAgents(state).map((definition) => ({
        name: definition.name,
        expose: definition.expose,
        description: definition.description,
        tools: [...definition.tools],
      })),
      diagnostics: state.diagnostics.map((entry) => ({ code: entry.code, severity: entry.severity, message: entry.message })),
      registryDiagnostics: this.registryDiagnostics.map((entry) => ({ ...entry })),
    }
  }

  /** Text listing for `/dspack-list`. */
  formatList() {
    if (this.states.size === 0) {
      const lines = [
        '0 packs registered — no dspack skills, MCP servers, agents, commands or hooks are loaded.',
        '',
        'Register one with:  /dspack-add <absolute path to a dspack directory>',
        'The trust dialog lists everything that would load and asks which capabilities to grant.',
      ]
      for (const entry of this.registryDiagnostics) lines.push(`registry: ${entry.code}: ${entry.message}`)
      return lines.join('\n')
    }
    const lines = [`${this.states.size} registered pack${this.states.size === 1 ? '' : 's'}`]
    for (const state of this.states.values()) {
      lines.push(`${state.record.id}  [${state.status}]  ${state.record.path}`)
      if (state.parsed?.icon !== undefined) {
        const icon = state.parsed.icon
        lines.push(`  icon: ${icon.path ?? icon.declared} (${icon.exists ? 'present' : 'missing'})`)
      }
      if (state.record.enabled === false) lines.push('  enabled: false')
      lines.push(
        `  granted: ${TRUST_KEYS.filter((key) => state.record.capabilities[key] === true).join(', ') || '(none)'}`,
      )
      lines.push(
        `  loaded: ${state.counts.skills} skills, ${state.counts.mcpServers} MCP servers, ${state.counts.agents} agents, ${state.counts.commands} commands, ${state.counts.hooks} hooks`,
      )
      for (const entry of state.diagnostics.filter((item) => item.severity === 'error' || item.severity === 'warning')) {
        lines.push(`  ${entry.severity}: ${entry.code}: ${entry.message}`)
      }
    }
    for (const entry of this.registryDiagnostics) lines.push(`registry: ${entry.code}: ${entry.message}`)
    return lines.join('\n')
  }

  /** Text summary shown after `/dspack-add` and in the trust question. */
  async previewText(parsed) {
    const lines = [
      `Pack: ${parsed.name} (${parsed.id})`,
      `Path: ${normalizePath(parsed.root)}`,
      `Fingerprint: ${parsed.fingerprint}`,
    ]
    if (parsed.icon !== undefined) {
      lines.push(`Icon: ${parsed.icon.path ?? parsed.icon.declared} (${parsed.icon.exists ? 'present' : 'missing'})`)
    }
    const skills = await discoverSkills(parsed.capabilities.skills.paths)
    if (skills.skills.length > 0) lines.push(`Skills (${skills.skills.length}): ${skills.skills.map((skill) => skill.name).join(', ')}`)
    if (parsed.capabilities.mcp.enabled) {
      const file = parsed.capabilities.mcp.paths[0]
      if (file !== undefined) {
        const mcp = await parseMcpConfig(file, parsed.root, parsed.id)
        if (mcp.servers.length > 0) {
          lines.push(`MCP servers (${mcp.servers.length}):`)
          for (const server of mcp.servers) {
            lines.push(`  - ${server.name} [${server.transport}] ${server.command.map((part) => (/\s/.test(part) ? JSON.stringify(part) : part)).join(' ')}`)
          }
        }
      }
    }
    if (parsed.capabilities.agents.enabled) {
      const agents = await discoverAgents(parsed.capabilities.agents.paths, parsed.id)
      if (agents.agents.length > 0) {
        lines.push(`Agents (${agents.agents.length}):`)
        for (const agent of agents.agents) lines.push(`  - ${agent.name} (${agent.expose}): ${agent.description}`)
      }
    }
    if (parsed.capabilities.commands.enabled) {
      const commands = await discoverCommands(parsed.capabilities.commands.paths)
      if (commands.commands.length > 0) {
        lines.push(`Commands (${commands.commands.length}): ${commands.commands.map((command) => `/${command.name}`).join(', ')}`)
      }
    }
    if (parsed.capabilities.hooks.enabled) {
      const file = parsed.capabilities.hooks.paths[0]
      if (file !== undefined) {
        const hooks = await parseHooksConfig(file, parsed.root)
        if (hooks.hooks.size > 0) {
          lines.push('Hooks:')
          for (const [event, entries] of hooks.hooks) {
            for (const entry of entries) lines.push(`  - ${event}: ${entry.command}`)
          }
        }
      }
    }
    return lines.join('\n')
  }

  /**
   * Ask for the capability grant.
   *
   * An empty selection keeps `defaults` when the pack is being re-authorized
   * (so re-adding a pack never silently revokes a grant) and otherwise grants
   * the safe default set.
   */
  async askCapabilities(parsed, preview, { agent, defaults } = {}) {
    const descriptions = {
      skills: 'Load SKILL.md skills into the profile-wide catalog.',
      agents: 'Load agent definitions as presets and/or dspack_delegate targets.',
      'mcp-http': 'Connect HTTP MCP servers declared in mcp.json.',
      'mcp-stdio': 'Start local MCP server processes declared in mcp.json.',
      commands: 'Register /<name> slash commands.',
      hooks: 'Run hook subprocesses on tool and session events.',
    }
    const fallback = Array.isArray(defaults) ? defaults : DEFAULT_GRANTED
    const fallbackText = fallback.length === 0
      ? 'Select nothing to grant no capabilities.'
      : `Select nothing to ${defaults === undefined ? 'grant the default set' : 'keep the current grants'}: ${fallback.join(', ')}.`
    const answer = await this.ctx.userQuestions.ask({
      questions: [{
        id: 'capabilities',
        header: 'dspack trust',
        question: `Grant capabilities for pack "${parsed.id}"?`,
        detail: `${preview}\n\n${fallbackText}`,
        multiSelect: true,
        options: TRUST_KEYS.map((key) => ({ label: key, description: descriptions[key] })),
      }],
      agent,
    })
    const item = answer?.answers?.find((entry) => entry.id === 'capabilities')
    const selected = Array.isArray(item?.selected) ? item.selected : []
    const effective = selected.length === 0 ? fallback : selected
    const granted = {}
    for (const key of TRUST_KEYS) granted[key] = effective.includes(key)
    return granted
  }

  /** Result text after a registration. */
  registrationText(state, reinstalled, { previousCapabilities, diffText } = {}) {
    const lines = [
      `${reinstalled ? 're-authorized' : 'registered'} ${state.record.id}  [${state.status}]`,
      `  path: ${state.record.path}`,
      `  granted: ${TRUST_KEYS.filter((key) => state.record.capabilities[key] === true).join(', ') || '(none)'}`,
      `  loaded: ${state.counts.skills} skills, ${state.counts.mcpServers} MCP servers, ${state.counts.agents} agents, ${state.counts.commands} commands, ${state.counts.hooks} hooks`,
    ]
    const capabilityChange = previousCapabilities === undefined
      ? undefined
      : formatCapabilityChange(previousCapabilities, state.record.capabilities)
    if (capabilityChange !== undefined) lines.push(capabilityChange)
    if (reinstalled && diffText !== undefined) {
      for (const line of diffText.split('\n')) lines.push(`  ${line}`)
    }
    const problems = state.diagnostics.filter((entry) => entry.severity === 'error' || entry.severity === 'warning')
    for (const entry of problems) lines.push(`  ${entry.severity}: ${entry.code}: ${entry.message}`)
    if (state.status === 'needs-review') {
      lines.push('  fingerprint mismatch: MCP and hooks are disabled until this pack is re-authorized.')
    }
    if (state.counts.skills > 0) {
      lines.push('  skills appear in the catalog at the next step; a name already provided by a nearer layer is shadowed.')
    }
    return lines.join('\n')
  }
}

/** Compare two registry paths regardless of separator style. */
function samePath(left, right) {
  return normalizePath(left).toLowerCase() === normalizePath(right).toLowerCase()
}

/**
 * Trim one command argument.
 *
 * Matching surrounding quotes are removed, and the result is always trimmed:
 * a composer that appends one space after a menu-picked command must produce
 * the same request as the bare command, not an argument of `" "`.
 */
function unquote(value) {
  if (value.length >= 2) {
    const first = value[0]
    const last = value[value.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return value.slice(1, -1).trim()
  }
  return value.trim()
}
