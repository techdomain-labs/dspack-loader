/**
 * MCP capability (common subset): one `dsh-mcp-client` entry per server.
 *
 * The loader mounts each server as a real Loader entry resolved by the host
 * loader, so no `@deepseek-ai/*` module is imported by this package.
 *
 * @module @techdomain-ai/dspack-loader/lib/mcp
 */

import path from 'node:path'
import { resolveInside, readJsonIfExists, sha256 } from './util.js'

/**
 * The only Harness package this loader imports at runtime. It is loaded
 * lazily so the rest of the loader (manifest, diff, skills, agents, commands,
 * hooks, tools) stays dependency-free and can be unit-tested under plain Node
 * without a DSH installation on the module resolution path.
 */
let mcpClientModule

/** Resolve `@deepseek-ai/dsh-mcp-client` on first use. */
async function loadMcpClient() {
  if (mcpClientModule === undefined) mcpClientModule = await import('@deepseek-ai/dsh-mcp-client')
  return mcpClientModule
}

/** Model-facing tool name prefix length budget. */
const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/**
 * Read `mcp.json` into mount-ready descriptors.
 *
 * @param file absolute mcp.json path
 * @param root absolute pack root
 * @param packId stable pack id
 * @returns `{ servers, diagnostics }`
 */
export async function parseMcpConfig(file, root, packId) {
  const diagnostics = []
  const json = await readJsonIfExists(file)
  if (json === undefined) return { servers: [], diagnostics }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `${file}: mcp.json must be a JSON object`, path: file })
    return { servers: [], diagnostics }
  }
  const table = json.mcpServers
  if (table === undefined) return { servers: [], diagnostics }
  if (table === null || typeof table !== 'object' || Array.isArray(table)) {
    diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `${file}: "mcpServers" must be an object`, path: file })
    return { servers: [], diagnostics }
  }

  const servers = []
  const usedServerNames = new Set()
  for (const [name, raw] of Object.entries(table)) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `${file}: server "${name}" must be an object`, path: file })
      continue
    }
    const kind = resolveTransport(raw)
    if (kind === 'sse') {
      diagnostics.push({
        code: 'mcp.transport-unsupported',
        severity: 'error',
        message: `${file}: server "${name}" uses SSE, which this Harness does not support; skipped`,
        path: file,
      })
      continue
    }
    if (kind === undefined) {
      diagnostics.push({
        code: 'capability.invalid',
        severity: 'error',
        message: `${file}: server "${name}" must declare "command" (stdio) or "url" (streamable-http)`,
        path: file,
      })
      continue
    }
    const serverName = uniqueServerName(packId, name, usedServerNames)
    if (serverName === undefined) {
      diagnostics.push({
        code: 'capability.invalid',
        severity: 'error',
        message: `${file}: server "${name}" cannot be named within [A-Za-z0-9_-]{1,32}; skipped`,
        path: file,
      })
      continue
    }
    if (kind === 'stdio') {
      if (typeof raw.command !== 'string' || raw.command.trim() === '') {
        diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `${file}: server "${name}" has no "command"`, path: file })
        continue
      }
      const cwd = await resolveCwd(root, raw.cwd)
      if (cwd === undefined) {
        diagnostics.push({
          code: 'capability.invalid',
          severity: 'error',
          message: `${file}: server "${name}" cwd escapes the pack root`,
          path: file,
        })
        continue
      }
      servers.push({
        name,
        serverName,
        transport: 'stdio',
        trust: 'mcp-stdio',
        command: [raw.command, ...(Array.isArray(raw.args) ? raw.args.map(String) : [])],
        config: {
          transport: 'stdio',
          serverName,
          command: raw.command,
          args: Array.isArray(raw.args) ? raw.args.map(String) : [],
          env: isStringRecord(raw.env) ? { ...raw.env } : {},
          cwd,
          failOnStartupError: false,
        },
      })
      continue
    }
    if (typeof raw.url !== 'string' || raw.url.trim() === '') {
      diagnostics.push({ code: 'capability.invalid', severity: 'error', message: `${file}: server "${name}" has no "url"`, path: file })
      continue
    }
    servers.push({
      name,
      serverName,
      transport: 'streamable-http',
      trust: 'mcp-http',
      command: [raw.url],
      config: {
        transport: 'streamable-http',
        serverName,
        url: raw.url,
        headers: isStringRecord(raw.headers) ? { ...raw.headers } : {},
        failOnStartupError: false,
      },
    })
  }
  return { servers, diagnostics }
}

/** Classify one declaration into a transport, `'sse'`, or `undefined`. */
function resolveTransport(raw) {
  const declared = typeof raw.type === 'string' ? raw.type.toLowerCase() : undefined
  if (declared === 'sse') return 'sse'
  if (declared === 'stdio') return typeof raw.command === 'string' ? 'stdio' : undefined
  if (declared === 'streamable-http' || declared === 'http') return typeof raw.url === 'string' ? 'streamable-http' : undefined
  if (declared !== undefined) return declared === 'sse' ? 'sse' : typeof raw.command === 'string' ? 'stdio' : typeof raw.url === 'string' ? 'streamable-http' : undefined
  if (typeof raw.command === 'string') return 'stdio'
  if (typeof raw.url === 'string') return 'streamable-http'
  return undefined
}

/** Resolve the working directory of one stdio server, defaulting to the pack root. */
async function resolveCwd(root, declared) {
  if (declared === undefined || declared === null || declared === '') return root
  if (typeof declared !== 'string') return undefined
  const absolute = path.resolve(root, declared)
  if (absolute === path.resolve(root)) return root
  return resolveInside(root, declared)
}

/** Whether every value of a plain object is a string. */
function isStringRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.values(value).every((entry) => typeof entry === 'string')
}

/**
 * Namespace one server: `<packId>__<name>` constrained to the plugin's
 * `serverName` pattern, truncating with a hash when it does not fit.
 */
export function uniqueServerName(packId, name, used) {
  const clean = (value) => value.replace(/[^A-Za-z0-9_-]+/g, '-')
  const candidate = clean(`${packId}__${clean(name)}`)
  let serverName = candidate
  if (!SERVER_NAME_PATTERN.test(serverName)) {
    const hash = sha256(`${packId}/${name}`).slice(0, 6)
    const budget = 32 - hash.length - 1
    serverName = `${candidate.slice(0, Math.max(1, budget))}-${hash}`
  }
  if (!SERVER_NAME_PATTERN.test(serverName)) return undefined
  let final = serverName
  let counter = 2
  while (used.has(final)) {
    const suffix = `-${counter}`
    final = `${serverName.slice(0, 32 - suffix.length)}${suffix}`
    counter += 1
  }
  used.add(final)
  return final
}

/**
 * Mount the pack's servers as child plugin fibers of the loader and await
 * their connection.
 *
 * @returns `{ fibers, servers, diagnostics }` where `servers` are the live ones
 */
export async function mountMcpServers(ctx, servers) {
  const diagnostics = []
  const fibers = []
  const mounted = []
  const McpClient = await loadMcpClient()
  for (const server of servers) {
    try {
      // One `dsh-mcp-client` instance per server, exactly as the specification
      // and the ACP adapter mount it: a child fiber owned by this plugin, so
      // unload, rescan and plugin toggles close the transport and unregister
      // the tools without leaving unmanaged Loader entries behind.
      const fiber = ctx.plugin(McpClient, server.config)
      fibers.push(fiber)
      await fiber.await()
      mounted.push({ ...server, fiber })
    } catch (error) {
      diagnostics.push({
        code: 'capability.invalid',
        severity: 'error',
        message: `mcp server "${server.name}" failed to start: ${error instanceof Error ? error.message : String(error)}`,
      })
    }
  }
  return { fibers, servers: mounted, diagnostics }
}

/** Dispose the given MCP client fibers in reverse mount order. */
export async function disposeMcpFibers(fibers) {
  for (const fiber of [...fibers].reverse()) {
    try {
      await fiber?.dispose?.()
    } catch {
      // Disposal failures are host diagnostics, not loader failures.
    }
  }
}

/** Model-facing tool names currently registered by one server name. */
export function mcpToolNames(ctx, serverName, scope) {
  const prefix = `mcp__${serverName}__`
  return ctx.tools
    .schemas(scope)
    .map((schema) => schema.name)
    .filter((name) => name.startsWith(prefix))
    .sort()
}
