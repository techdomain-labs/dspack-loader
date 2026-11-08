/**
 * Skills capability (common subset): `<skillsRoot>/<name>/SKILL.md` or
 * `<skillsRoot>/<name>.md`, scanned one level deep and re-read on every
 * `list()`/`get()` so edits are visible at the next pre-step.
 *
 * @module @techdomain-ai/dspack-loader/lib/skills
 */

import path from 'node:path'
import {
  asError,
  isDirectory,
  isFile,
  isKebabCase,
  listOneLevel,
  parseFrontmatter,
  readTextIfExists,
} from './util.js'

/** Skills always rank as custom (300): below project roots, above user and bundled. */
export const DSPACK_SKILL_RANK = 300

/**
 * Discover the skills declared by one pack directory.
 *
 * @param roots absolute skill roots (already path-checked against the pack)
 * @param signal cancellation
 * @returns `{ skills, diagnostics }`
 */
export async function discoverSkills(roots, signal) {
  const skills = []
  const diagnostics = []
  const seen = new Set()
  for (const root of roots) {
    if (!(await isDirectory(root))) {
      // A missing default directory is normal: a pack may ship only MCP or agents.
      diagnostics.push({ code: 'capability.invalid', severity: 'warning', message: `skills: directory does not exist: ${root}` })
      continue
    }
    const entries = await listOneLevel(root, signal)
    for (const entry of entries) {
      signal?.throwIfAborted()
      let file
      let directory
      let baseName
      if (entry.isDirectory()) {
        file = path.join(root, entry.name, 'SKILL.md')
        if (!(await isFile(file))) continue
        directory = path.join(root, entry.name)
        baseName = entry.name
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        file = path.join(root, entry.name)
        directory = root
        baseName = entry.name.slice(0, -3)
      } else {
        continue
      }
      const parsed = await readSkill(file, baseName, directory)
      if (parsed.error !== undefined) {
        diagnostics.push({ code: 'skill.invalid', severity: 'error', message: `${file}: ${parsed.error}`, path: file })
        continue
      }
      if (seen.has(parsed.skill.name)) {
        diagnostics.push({
          code: 'skill.invalid',
          severity: 'error',
          message: `duplicate skill "${parsed.skill.name}" in this pack; keeping the first declaration`,
          path: file,
        })
        continue
      }
      seen.add(parsed.skill.name)
      skills.push(parsed.skill)
    }
  }
  skills.sort((left, right) => left.name.localeCompare(right.name))
  return { skills, diagnostics }
}

/** Read and validate one skill file; returns `{ skill }` or `{ error }`. */
export async function readSkill(file, baseName, directory) {
  let text
  try {
    text = await readTextIfExists(file)
  } catch (error) {
    return { error: asError(error).message }
  }
  if (text === undefined) return { error: 'file disappeared while scanning' }
  const { data, body } = parseFrontmatter(text)
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const description = typeof data.description === 'string' ? data.description.trim() : ''
  if (name === '') return { error: 'frontmatter must declare "name"' }
  if (description === '') return { error: 'frontmatter must declare "description"' }
  if (!isKebabCase(name)) return { error: `skill name "${name}" must be kebab-case` }
  if (baseName !== undefined && !isKebabCase(baseName)) {
    return { error: `skill file or directory "${baseName}" must be kebab-case` }
  }
  const whenToUse = typeof data.whenToUse === 'string' && data.whenToUse.trim() !== '' ? data.whenToUse.trim() : undefined
  const modelInvocable = data['disable-model-invocation'] !== true
  const userInvocable = data['user-invocable'] !== false
  return {
    skill: {
      name,
      description,
      whenToUse,
      content: body.replace(/^\r?\n/, ''),
      file,
      directory,
      invocation: { modelInvocable, userInvocable },
    },
  }
}

/**
 * Decide which declared skill names one pack may publish.
 *
 * SPEC §5.1: when two dspacks declare the same skill name, the later-loaded
 * pack's declaration is not loaded and the diagnostic names both packs. The
 * caller supplies the owners of the names already claimed by earlier packs.
 *
 * @param packId the pack being loaded
 * @param names every skill name the pack declares
 * @param owners `Map<name, { packId, path }>` of names claimed by earlier packs
 * @returns `{ excluded, conflicts }`; `excluded` are the names not to publish
 */
export function resolveSkillConflicts(packId, names, owners) {
  const table = owners instanceof Map ? owners : new Map(Object.entries(owners ?? {}))
  const excluded = new Set()
  const conflicts = []
  for (const name of names) {
    const owner = table.get(name)
    if (owner === undefined || owner.packId === packId) continue
    excluded.add(name)
    conflicts.push({ name, owner: owner.packId, ownerPath: owner.path })
  }
  return { excluded, conflicts }
}

/**
 * Create the skill provider for one pack.
 *
 * @param ctx context carrying `skills`
 * @param root absolute skills root (the first declared path)
 * @param packId stable pack id
 * @param excluded names shadowed by an earlier-loaded pack (not published)
 * @param onDiagnostics receives discovery diagnostics
 * @returns disposer from `registerProvider`
 */
export function registerSkillProvider(ctx, { roots, packId, excluded, control, onDiagnostics }) {
  const providerName = `dspack:${packId}`
  const shadowed = excluded instanceof Set ? excluded : new Set(excluded ?? [])
  return ctx.skills.registerProvider((providerControl) => ({
    name: providerName,
    async list() {
      const { skills, diagnostics } = await discoverSkills(roots, providerControl.signal)
      if (diagnostics.length > 0) onDiagnostics?.(diagnostics)
      const candidates = skills.filter((skill) => !shadowed.has(skill.name)).map((skill) => ({
        name: skill.name,
        description: skill.description,
        ...(skill.whenToUse === undefined ? {} : { whenToUse: skill.whenToUse }),
        invocation: skill.invocation,
        source: 'custom',
        provider: providerName,
        rank: DSPACK_SKILL_RANK,
        path: skill.file,
        resourceBase: { kind: 'directory', path: skill.directory },
        locator: skill.file,
        metadata: { packId },
      }))
      // Discovery is a synchronous one-level directory scan, so it is complete
      // within this revision. The value MUST be `true`: this Harness only
      // publishes a catalog message for a complete snapshot
      // (`dsh-tool-skill`: `if (!snapshot.complete) return decision`), so
      // `false` would make every dspack skill invisible to the model even
      // though `skill` could still resolve the name on demand.
      // Freshness comes from re-scanning here on every call, not from `complete`.
      return { candidates, complete: true }
    },
    async get(candidate) {
      if (typeof candidate?.locator !== 'string') return undefined
      // A name shadowed by an earlier pack must not resolve either: a stale
      // catalog entry from before the conflict was recomputed still carries
      // this locator.
      if (shadowed.has(candidate.name)) return undefined
      const read = await readSkill(candidate.locator, undefined, path.dirname(candidate.locator))
      if (read.error !== undefined) {
        onDiagnostics?.([{ code: 'skill.invalid', severity: 'error', message: `${candidate.locator}: ${read.error}`, path: candidate.locator }])
        return undefined
      }
      return {
        ...candidate,
        content: read.skill.content,
        resourceBase: candidate.resourceBase ?? { kind: 'directory', path: path.dirname(candidate.locator) },
      }
    },
  }))
}
