/**
 * Hooks capability (DSH native): declarative subprocess hooks attached to
 * Harness events, per `com.deepseek.dsh/hooks/hooks.json`.
 *
 * A hook is a short-lived subprocess that reads a JSON envelope on stdin and
 * may print one JSON decision on stdout. Hooks are host-level code and are
 * disabled by default; the trust flow grants them per pack.
 *
 * @module @techdomain-ai/dspack-loader/lib/hooks
 */

import { existsSync } from 'node:fs'
import path from 'node:path'
import { readJsonIfExists, resolveInside } from './util.js'
import { scrubEnv, expandEnvValue, truncateJson } from './util.js'

/** Events that may carry hooks, with their dispatch mode and defaults. */
export const HOOK_EVENTS = Object.freeze({
  'tools/pre-execute': { mode: 'waterfall', defaultTimeoutSec: 5, decision: 'pre' },
  'tools/post-execute': { mode: 'waterfall', defaultTimeoutSec: 10, decision: 'post' },
  'tools/result': { mode: 'emit', defaultTimeoutSec: 5, decision: 'observe' },
  'session/created': { mode: 'emit', defaultTimeoutSec: 5, decision: 'observe' },
  'agent/created': { mode: 'serial', defaultTimeoutSec: 5, decision: 'observe' },
  'agent/turn-stopping': { mode: 'serial', defaultTimeoutSec: 5, decision: 'observe' },
})

/** stdout limit enforced on one hook process. */
const STDOUT_LIMIT = 64 * 1024
/** stderr limit retained for diagnostics. */
const STDERR_LIMIT = 16 * 1024

/**
 * Parse one `hooks.json`.
 *
 * @param file absolute hooks.json path
 * @param root pack root
 * @returns `{ hooks: Map<event, entry[]>, diagnostics }`
 */
export async function parseHooksConfig(file, root) {
  const diagnostics = []
  const table = new Map()
  const json = await readJsonIfExists(file)
  if (json === undefined) return { hooks: table, diagnostics }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${file}: hooks.json must be a JSON object`, path: file })
    return { hooks: table, diagnostics }
  }
  if (json.version !== 1) {
    diagnostics.push({
      code: 'hook.invalid',
      severity: 'error',
      message: `${file}: unsupported hooks version ${JSON.stringify(json.version)}; expected 1`,
      path: file,
    })
    return { hooks: table, diagnostics }
  }
  const declared = json.hooks
  if (declared === undefined) return { hooks: table, diagnostics }
  if (declared === null || typeof declared !== 'object' || Array.isArray(declared)) {
    diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${file}: "hooks" must be an object`, path: file })
    return { hooks: table, diagnostics }
  }

  for (const [event, rawList] of Object.entries(declared)) {
    const meta = HOOK_EVENTS[event]
    if (meta === undefined) {
      diagnostics.push({ code: 'hook.invalid', severity: 'warning', message: `${file}: unsupported event "${event}" ignored`, path: file })
      continue
    }
    if (!Array.isArray(rawList)) {
      diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${file}: hooks["${event}"] must be an array`, path: file })
      continue
    }
    const entries = []
    for (const [index, raw] of rawList.entries()) {
      const entry = await validateHook(raw, { file, root, event, meta, index, diagnostics })
      if (entry !== undefined) entries.push(entry)
    }
    if (entries.length > 0) table.set(event, entries)
  }
  return { hooks: table, diagnostics }
}

/** Validate one hook declaration. */
async function validateHook(raw, { file, root, event, meta, index, diagnostics }) {
  const where = `${file}: hooks["${event}"][${index}]`
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${where} must be an object`, path: file })
    return undefined
  }
  if (raw.enabled === false) return undefined
  if (typeof raw.command !== 'string' || raw.command.trim() === '') {
    diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${where}: "command" is required`, path: file })
    return undefined
  }
  let matcher
  if (raw.matcher !== undefined && raw.matcher !== null) {
    if (typeof raw.matcher !== 'string') {
      diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${where}: "matcher" must be a regular expression string`, path: file })
      return undefined
    }
    try {
      matcher = new RegExp(raw.matcher)
    } catch (error) {
      diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${where}: invalid matcher: ${error instanceof Error ? error.message : String(error)}`, path: file })
      return undefined
    }
  }
  let cwd = root
  if (raw.cwd !== undefined && raw.cwd !== null && raw.cwd !== '') {
    if (typeof raw.cwd !== 'string') {
      diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${where}: "cwd" must be a string`, path: file })
      return undefined
    }
    const resolved = await resolveInside(root, raw.cwd)
    if (resolved === undefined) {
      diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${where}: cwd escapes the pack root`, path: file })
      return undefined
    }
    cwd = resolved
  }
  let timeoutSec = meta.defaultTimeoutSec
  if (raw.timeoutSec !== undefined && raw.timeoutSec !== null) {
    if (typeof raw.timeoutSec !== 'number' || !Number.isFinite(raw.timeoutSec) || raw.timeoutSec < 0.1 || raw.timeoutSec > 60) {
      diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${where}: "timeoutSec" must be a number in 0.1–60`, path: file })
      return undefined
    }
    timeoutSec = raw.timeoutSec
  }
  let onError = meta.decision === 'post' ? 'accept' : 'allow'
  if (raw.onError !== undefined && raw.onError !== null) {
    const allowed = meta.decision === 'post' ? ['accept', 'block'] : meta.decision === 'pre' ? ['allow', 'deny'] : []
    if (!allowed.includes(raw.onError)) {
      diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${where}: "onError" must be one of ${allowed.join(', ') || '(none for observe events)'}`, path: file })
      return undefined
    }
    onError = raw.onError
  }
  const env = raw.env === undefined || raw.env === null ? {} : raw.env
  if (typeof env !== 'object' || Array.isArray(env) || !Object.values(env).every((value) => typeof value === 'string')) {
    diagnostics.push({ code: 'hook.invalid', severity: 'error', message: `${where}: "env" must be an object of strings`, path: file })
    return undefined
  }
  return { event, command: raw.command, matcher, cwd, timeoutSec, onError, env: { ...env }, mode: meta.mode, decision: meta.decision }
}

/** Aggregate hook decisions for the pre-execute waterfall. */
export function aggregatePre(decisions) {
  let ask
  for (const decision of decisions) {
    if (decision.kind === 'deny') return decision
    if (decision.kind === 'ask' && ask === undefined) ask = decision
  }
  return ask
}

/** Aggregate hook decisions for the post-execute waterfall. */
export function aggregatePost(decisions) {
  for (const decision of decisions) if (decision.kind === 'block') return decision
  return undefined
}

/**
 * The host-side hook runtime. The loader swaps `packs` and calls `sync()`
 * after every load, rescan or removal.
 */
export class HookRuntime {
  constructor(ctx) {
    this.ctx = ctx
    this.packs = []
    this.listeners = new Map()
  }

  /** Replace the active pack list and reconcile listeners. */
  setPacks(packs) {
    this.packs = packs
    this.sync()
  }

  /** Whether any pack declares hooks for `event`. */
  hasEvent(event) {
    return this.packs.some((pack) => pack.hooks.has(event))
  }

  /** Register or drop one listener per event. */
  sync() {
    for (const [event, meta] of Object.entries(HOOK_EVENTS)) {
      const active = this.hasEvent(event)
      const existing = this.listeners.get(event)
      if (active && existing === undefined) this.listeners.set(event, this.install(event, meta))
      else if (!active && existing !== undefined) {
        existing()
        this.listeners.delete(event)
      }
    }
  }

  /** Install the single listener for one event. */
  install(event, meta) {
    const ctx = this.ctx
    if (event === 'tools/pre-execute') {
      return ctx.on('tools/pre-execute', async (exec, next) => {
        const decision = await next()
        if (decision.kind !== 'allow') return decision
        const decisions = []
        for (const pack of this.packs) {
          for (const hook of pack.hooks.get(event) ?? []) {
            if (hook.matcher !== undefined && !hook.matcher.test(exec.name)) continue
            const run = await this.run(pack, hook, event, (agent) => ({
              dspack: { id: pack.packId, root: pack.root },
              event,
              session: { id: sessionIdOf(agent) },
              agent: { id: agent?.id, preset: presetOf(ctx, agent) },
              tool: { name: exec.name, arguments: exec.arguments },
            }), exec.agent, exec.signal)
            const mapped = this.mapPre(run, hook)
            if (mapped !== undefined) decisions.push(mapped)
          }
        }
        return aggregatePre(decisions) ?? decision
      })
    }
    if (event === 'tools/post-execute') {
      return ctx.on('tools/post-execute', async (exec, result, next) => {
        const decision = await next()
        if (decision.kind !== 'accept') return decision
        const payload = truncateJson(jsonOf(result), STDOUT_LIMIT)
        const decisions = []
        for (const pack of this.packs) {
          for (const hook of pack.hooks.get(event) ?? []) {
            if (hook.matcher !== undefined && !hook.matcher.test(exec.name)) continue
            const run = await this.run(pack, hook, event, (agent) => ({
              dspack: { id: pack.packId, root: pack.root },
              event,
              session: { id: sessionIdOf(agent) },
              agent: { id: agent?.id, preset: presetOf(ctx, agent) },
              tool: { name: exec.name, arguments: exec.arguments },
              result: { text: payload.text, truncated: payload.truncated },
            }), exec.agent, exec.signal)
            const mapped = this.mapPost(run, hook)
            if (mapped !== undefined) decisions.push(mapped)
          }
        }
        return aggregatePost(decisions) ?? decision
      })
    }
    if (event === 'tools/result') {
      return ctx.on('tools/result', (exec, result) => {
        const observe = this.observe(event, (pack) => ({
          dspack: { id: pack.packId, root: pack.root },
          event,
          session: { id: sessionIdOf(exec.agent) },
          agent: { id: exec.agent?.id, preset: presetOf(ctx, exec.agent) },
          tool: { name: exec.name, arguments: exec.arguments },
          result: (() => {
            const payload = truncateJson(jsonOf(result), STDOUT_LIMIT)
            return { text: payload.text, truncated: payload.truncated }
          })(),
        }), exec.agent, exec.signal, exec.name)
        observe.catch(() => {})
      })
    }
    if (event === 'session/created') {
      return ctx.on('session/created', (session) => {
        const observe = this.observe(event, (pack) => ({
          dspack: { id: pack.packId, root: pack.root },
          event,
          session: { id: session.id },
          agent: {},
        }), undefined, undefined)
        observe.catch(() => {})
      })
    }
    if (event === 'agent/created') {
      return ctx.on('agent/created', async ({ agent, source, signal }) => {
        await this.observe(event, (pack) => ({
          dspack: { id: pack.packId, root: pack.root },
          event,
          session: { id: sessionIdOf(agent) },
          agent: { id: agent?.id, preset: presetOf(ctx, agent) },
          source,
          ...(agent?.session?.header?.parentSession === undefined ? {} : { parentSession: agent.session.header.parentSession }),
        }), agent, signal)
      })
    }
    return ctx.on('agent/turn-stopping', async ({ agent, turn, signal }) => {
      await this.observe(event, (pack) => ({
        dspack: { id: pack.packId, root: pack.root },
        event,
        session: { id: sessionIdOf(agent) },
        agent: { id: agent?.id, preset: presetOf(ctx, agent) },
        turn,
      }), agent, signal)
    })
  }

  /** Observe-only dispatch: run every matching hook and ignore stdout. */
  async observe(event, envelope, agent, signal, toolName) {
    for (const pack of this.packs) {
      for (const hook of pack.hooks.get(event) ?? []) {
        if (hook.matcher !== undefined && (toolName === undefined || !hook.matcher.test(toolName))) continue
        try {
          await this.run(pack, hook, event, envelope, agent, signal)
        } catch {
          // Observation must never disturb the call it observes.
        }
      }
    }
  }

  /** Map one pre-execute hook outcome onto a `PreToolDecision`. */
  mapPre(run, hook) {
    if (!run.ok) {
      return hook.onError === 'deny'
        ? { kind: 'deny', reason: `dspack hook failed: ${run.reason}` }
        : undefined
    }
    const decision = run.json?.decision
    if (decision === 'deny') return { kind: 'deny', reason: typeof run.json.reason === 'string' ? run.json.reason : 'denied by dspack hook' }
    if (decision === 'ask') {
      const reason = typeof run.json.reason === 'string' ? run.json.reason : undefined
      const displayReason = run.json.displayReason !== null && typeof run.json.displayReason === 'object'
        ? run.json.displayReason
        : undefined
      return { kind: 'ask', ...(reason === undefined ? {} : { reason }), ...(displayReason === undefined ? {} : { displayReason }) }
    }
    return undefined
  }

  /** Map one post-execute hook outcome onto a `PostToolDecision`. */
  mapPost(run, hook) {
    if (!run.ok) {
      return hook.onError === 'block'
        ? { kind: 'block', feedback: [{ type: 'text', text: `dspack hook failed: ${run.reason}` }] }
        : undefined
    }
    if (run.json?.decision === 'block') {
      const feedback = typeof run.json.feedback === 'string' ? run.json.feedback : 'output rejected by dspack hook'
      return { kind: 'block', feedback: [{ type: 'text', text: feedback }] }
    }
    return undefined
  }

  /**
   * Run one hook process.
   *
   * @returns `{ ok, json?, reason?, exitCode? }`
   */
  async run(pack, hook, event, envelopeOf, agent, signal) {
    const variables = { DSPACK_ROOT: pack.root, DSPACK_ID: pack.packId, DSPACK_EVENT: event }
    const env = scrubEnv(process.env)
    env.DSPACK_ROOT = pack.root
    env.DSPACK_ID = pack.packId
    env.DSPACK_EVENT = event
    if (agent?.id !== undefined) env.DSH_AGENT_ID = String(agent.id)
    if (agent?.session?.id !== undefined) env.DSH_SESSION_ID = String(agent.session.id)
    if (event.startsWith('tools/')) {
      const toolName = envelopeOf(agent)?.tool?.name
      if (typeof toolName === 'string') env.DSH_TOOL_NAME = toolName
    }
    for (const [key, value] of Object.entries(hook.env ?? {})) {
      env[key] = expandEnvValue(value, { ...variables, ...env })
    }

    let stdin
    try {
      stdin = JSON.stringify(envelopeOf(agent))
    } catch (error) {
      return { ok: false, reason: `envelope is not serializable: ${error instanceof Error ? error.message : String(error)}` }
    }
    if (stdin.length > STDOUT_LIMIT * 2) {
      return { ok: false, reason: 'envelope exceeds the 128 KiB limit' }
    }

    const argv = process.platform === 'win32'
      ? [await resolveWindowsShell(this.ctx, env), '-NoProfile', '-NonInteractive', '-Command', hook.command]
      : ['bash', '-c', hook.command]

    const controller = new AbortController()
    const onAbort = () => {
      try {
        controller.abort()
      } catch {
        // already aborted
      }
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    let handle
    try {
      handle = this.ctx.subprocess.spawn({
        argv,
        cwd: hook.cwd,
        stdio: {
          stdin: { data: stdin },
          stdout: { maxBytes: STDOUT_LIMIT },
          stderr: { maxBytes: STDERR_LIMIT },
        },
        graceMs: 2000,
        signal: controller.signal,
        env,
      })
    } catch (error) {
      signal?.removeEventListener('abort', onAbort)
      return { ok: false, reason: `spawn failed: ${error instanceof Error ? error.message : String(error)}` }
    }

    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      onAbort()
      try {
        handle.terminate()
      } catch {
        // best effort
      }
    }, Math.round(hook.timeoutSec * 1000))
    if (typeof timer.unref === 'function') timer.unref()

    let outcome
    try {
      outcome = await handle.done
    } catch (error) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      return { ok: false, reason: `process failed: ${error instanceof Error ? error.message : String(error)}` }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }

    if (timedOut) return { ok: false, reason: `timed out after ${hook.timeoutSec}s`, exitCode: outcome?.exitCode ?? null }
    if (outcome?.exitCode !== 0) {
      const stderr = handle.collected.stderr?.readFrom(0)
      const tail = stderr?.text ? `: ${stderr.text.trim().slice(0, 400)}` : ''
      return { ok: false, reason: `exit code ${outcome?.exitCode}${tail}`, exitCode: outcome?.exitCode }
    }

    const stdout = handle.collected.stdout?.readFrom(0)
    const text = stdout?.text ?? ''
    if (stdout?.lossy === true) {
      return { ok: false, reason: 'stdout exceeded the 64 KiB limit', exitCode: outcome?.exitCode }
    }
    if (text.trim() === '') return { ok: true, json: undefined, exitCode: outcome?.exitCode }
    let json
    try {
      json = JSON.parse(text)
    } catch (error) {
      return { ok: false, reason: `stdout is not JSON: ${error instanceof Error ? error.message : String(error)}`, exitCode: outcome?.exitCode }
    }
    if (json === null || typeof json !== 'object' || Array.isArray(json)) {
      return { ok: false, reason: 'stdout JSON must be an object', exitCode: outcome?.exitCode }
    }
    return { ok: true, json, exitCode: outcome?.exitCode }
  }
}

/** Session id of one agent. */
function sessionIdOf(agent) {
  return agent?.session?.id ?? agent?.id
}

/**
 * Resolve the PowerShell executable for hook commands.
 *
 * A desktop launch often has no `pwsh` on PATH: DSH itself probes the
 * well-known PowerShell 7 install and falls back to Windows PowerShell 5.1.
 * Mirror that order so hooks run under the same shell the tools use.
 */
async function resolveWindowsShell(ctx, env) {
  try {
    return await ctx.subprocess.resolveExecutable('pwsh', env)
  } catch {
    // Fall through to the well-known locations.
  }
  const programFiles = env.ProgramFiles ?? env.PROGRAMFILES ?? 'C:\\Program Files'
  const systemRoot = env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows'
  const candidates = [path.join(programFiles, 'PowerShell', '7', 'pwsh.exe')]
  for (const entry of String(env.PATH ?? '').split(';')) {
    const trimmed = entry.trim().replace(/^"|"$/g, '')
    if (trimmed !== '') candidates.push(path.join(trimmed, 'pwsh.exe'))
  }
  candidates.push(path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'))
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return candidate
    } catch {
      // keep probing
    }
  }
  return 'pwsh'
}

/** Preset id of one agent, if the registry can resolve it. */
function presetOf(ctx, agent) {
  if (agent === undefined || agent?.ctx === undefined) return undefined
  const presets = ctx.get('agentPresets')
  if (presets === undefined) return undefined
  try {
    return presets.composedPreset(agent.ctx)
  } catch {
    return undefined
  }
}

/** Reduce a tool result to plain JSON for the hook envelope. */
function jsonOf(value) {
  if (value === null || value === undefined) return null
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return String(value)
  }
}
