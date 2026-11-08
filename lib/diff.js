/**
 * Re-registration diff: what one pack declares now, compared with what the
 * record already had. SPEC §6.3 step 7 requires `/dspack-add` on an already
 * registered pack to show the difference before asking for trust again.
 *
 * The diff is deliberately text-only and built from the same discovery
 * functions the loader uses, so it describes exactly what would load.
 *
 * @module @techdomain-ai/dspack-loader/lib/diff
 */

import { discoverSkills } from './skills.js'
import { parseMcpConfig } from './mcp.js'
import { discoverAgents } from './agents.js'
import { discoverCommands } from './commands.js'
import { parseHooksConfig } from './hooks.js'

/** The five capability surfaces compared by the re-registration diff. */
export const SURFACE_KEYS = ['skills', 'mcpServers', 'agents', 'commands', 'hooks']

/** Human labels used in the rendered diff. */
export const SURFACE_LABELS = Object.freeze({
  skills: 'skills',
  mcpServers: 'MCP servers',
  agents: 'agents',
  commands: 'commands',
  hooks: 'hooks',
})

/**
 * Read one parsed pack's declared capability surface.
 *
 * @param parsed result of `parsePack`
 * @returns `{ skills, mcpServers, agents, commands, hooks, fingerprint }`
 *   where every list is a sorted array of display labels
 */
export async function collectSurface(parsed) {
  const surface = {
    skills: [],
    mcpServers: [],
    agents: [],
    commands: [],
    hooks: [],
    fingerprint: parsed.fingerprint,
  }

  const skills = await discoverSkills(parsed.capabilities.skills.paths)
  surface.skills = [...new Set(skills.skills.map((skill) => skill.name))].sort()

  if (parsed.capabilities.mcp.enabled) {
    const file = parsed.capabilities.mcp.paths[0]
    if (file !== undefined) {
      const mcp = await parseMcpConfig(file, parsed.root, parsed.id)
      surface.mcpServers = [...new Set(mcp.servers.map((server) => `${server.name} [${server.transport}]`))].sort()
    }
  }

  if (parsed.capabilities.agents.enabled) {
    const agents = await discoverAgents(parsed.capabilities.agents.paths, parsed.id)
    surface.agents = [...new Set(agents.agents.map((agent) => `${agent.name} (${agent.expose})`))].sort()
  }

  if (parsed.capabilities.commands.enabled) {
    const commands = await discoverCommands(parsed.capabilities.commands.paths)
    surface.commands = [...new Set(commands.commands.map((command) => `/${command.name}`))].sort()
  }

  if (parsed.capabilities.hooks.enabled) {
    const file = parsed.capabilities.hooks.paths[0]
    if (file !== undefined) {
      const hooks = await parseHooksConfig(file, parsed.root)
      const entries = []
      for (const [event, list] of hooks.hooks) {
        for (const entry of list) entries.push(`${event}: ${entry.command}`)
      }
      surface.hooks = [...new Set(entries)].sort()
    }
  }

  return surface
}

/**
 * Compare two surfaces.
 *
 * @param previous previous surface, or `undefined` when it cannot be read
 * @param next current surface
 * @returns `{ changed, fingerprint: { from, to, changed }, added, removed }`
 */
export function diffSurfaces(previous, next) {
  const added = {}
  const removed = {}
  for (const key of SURFACE_KEYS) {
    const before = new Set(previous?.[key] ?? [])
    const after = new Set(next?.[key] ?? [])
    added[key] = [...after].filter((entry) => !before.has(entry)).sort()
    removed[key] = [...before].filter((entry) => !after.has(entry)).sort()
  }
  const from = previous?.fingerprint
  const to = next?.fingerprint
  const fingerprintChanged = previous !== undefined && from !== to
  const listChanged = SURFACE_KEYS.some((key) => added[key].length > 0 || removed[key].length > 0)
  return {
    changed: previous === undefined || fingerprintChanged || listChanged,
    readable: previous !== undefined,
    fingerprint: { from, to, changed: fingerprintChanged },
    added,
    removed,
  }
}

/**
 * Render a surface diff for the trust dialog.
 *
 * @param diff result of `diffSurfaces`
 * @returns multi-line text; always says "no changes" when nothing changed
 */
export function formatSurfaceDiff(diff) {
  if (diff === undefined) return ''
  if (!diff.readable) {
    return 'Changes since the previous registration: the previous pack state could not be read; every declaration below is new.'
  }
  if (!diff.changed) {
    return 'Changes since the previous registration: no changes (same capabilities and fingerprint).'
  }
  const lines = ['Changes since the previous registration:']
  if (diff.fingerprint.changed) {
    lines.push(`  fingerprint: ${diff.fingerprint.from ?? '(none)'} -> ${diff.fingerprint.to ?? '(none)'}`)
  } else {
    lines.push('  fingerprint: unchanged')
  }
  let listed = false
  for (const key of SURFACE_KEYS) {
    if (diff.added[key].length > 0) {
      lines.push(`  + ${SURFACE_LABELS[key]}: ${diff.added[key].join(', ')}`)
      listed = true
    }
    if (diff.removed[key].length > 0) {
      lines.push(`  - ${SURFACE_LABELS[key]}: ${diff.removed[key].join(', ')}`)
      listed = true
    }
  }
  if (!listed) lines.push('  capability files changed; no capabilities were added or removed.')
  return lines.join('\n')
}

/**
 * Compare the two authorized-capability maps and render one line, or
 * `undefined` when the grant did not change.
 *
 * @param previous previous `capabilities` record
 * @param next newly granted `capabilities` record
 */
export function formatCapabilityChange(previous, next) {
  const keys = [...new Set([...Object.keys(previous ?? {}), ...Object.keys(next ?? {})])].sort()
  const added = keys.filter((key) => next?.[key] === true && previous?.[key] !== true)
  const removed = keys.filter((key) => previous?.[key] === true && next?.[key] !== true)
  if (added.length === 0 && removed.length === 0) return undefined
  const parts = []
  if (added.length > 0) parts.push(`+${added.join(', ')}`)
  if (removed.length > 0) parts.push(`-${removed.join(', ')}`)
  return `  grants changed: ${parts.join(' ')}`
}
