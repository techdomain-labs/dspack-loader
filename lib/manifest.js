/**
 * dspack manifest parsing: the root `plugin.json`, the optional
 * `com.deepseek.dsh/manifest.json`, and the effective capability paths.
 *
 * @module @techdomain-ai/dspack-loader/lib/manifest
 */

import path from 'node:path'
import {
  fingerprintFiles,
  isDirectory,
  isFile,
  listFilesRecursive,
  normalizePath,
  readJsonIfExists,
  resolveInside,
  sha256,
  shortPathHash,
} from './util.js'

/** Root manifest file, relative to the pack root. */
export const ROOT_MANIFEST = 'plugin.json'
/** DSH-native segment directory. */
export const NATIVE_DIR = 'com.deepseek.dsh'
/** DSH-native manifest file. */
export const NATIVE_MANIFEST = `${NATIVE_DIR}/manifest.json`
/** Only schema version accepted by this loader. */
export const SUPPORTED_SCHEMA_VERSION = 1

/** Capability keys accepted in `capabilities`. */
export const CAPABILITY_KEYS = ['skills', 'mcp', 'agents', 'commands', 'hooks']

/** Default capability locations, relative to the pack root. */
export const DEFAULT_CAPABILITY_PATHS = Object.freeze({
  skills: ['./skills'],
  mcp: './mcp.json',
  agents: [`./${NATIVE_DIR}/agents`],
  commands: [`./${NATIVE_DIR}/commands`],
  hooks: `./${NATIVE_DIR}/hooks/hooks.json`,
})

/** Trust keys recorded for one pack. */
export const DEFAULT_TRUST = Object.freeze({
  skills: true,
  'mcp-http': true,
  'mcp-stdio': false,
  agents: true,
  commands: false,
  hooks: false,
})

/** A pack that cannot be loaded at all. */
export class PackParseError extends Error {
  constructor(message, code = 'manifest.invalid') {
    super(message)
    this.name = 'PackParseError'
    this.code = code
  }
}

/** One diagnostic record shared by tools, commands and the log. */
export function diagnostic(code, message, extra = {}) {
  return { code, message, severity: extra.severity ?? 'error', ...extra }
}

/** Whether a value is a non-empty string. */
function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * Read one pack root into its effective, path-checked definition.
 *
 * @param root absolute pack root
 * @param options.existingIds ids already registered by other packs
 * @returns parsed pack with diagnostics and fingerprint inputs
 * @throws {PackParseError} when the root manifest or schema is unusable
 */
export async function parsePack(root, options = {}) {
  const warnings = []
  const diagnostics = []

  if (!(await isDirectory(root))) {
    throw new PackParseError(`pack root is not a directory: ${root}`, 'path.missing')
  }
  const realRoot = await resolveInside(root, '.')
  if (realRoot === undefined) throw new PackParseError(`pack root cannot be resolved: ${root}`, 'path.missing')

  const pluginJsonPath = path.join(realRoot, ROOT_MANIFEST)
  if (!(await isFile(pluginJsonPath))) {
    throw new PackParseError(`missing required ${ROOT_MANIFEST}`, 'manifest.invalid')
  }
  const pluginJson = await readJsonIfExists(pluginJsonPath)
  if (pluginJson === null || typeof pluginJson !== 'object' || Array.isArray(pluginJson)) {
    throw new PackParseError(`${ROOT_MANIFEST} must be a JSON object`, 'manifest.invalid')
  }
  if (!nonEmptyString(pluginJson.name)) {
    throw new PackParseError(`${ROOT_MANIFEST}: "name" is required`, 'manifest.invalid')
  }
  if (!nonEmptyString(pluginJson.$schema)) {
    warnings.push(diagnostic('manifest.invalid', `${ROOT_MANIFEST}: "$schema" is missing; continuing`, { severity: 'warning' }))
  }

  const nativeManifestPath = path.join(realRoot, NATIVE_MANIFEST)
  const nativeManifest = (await isFile(nativeManifestPath)) ? await readJsonIfExists(nativeManifestPath) : undefined
  if (nativeManifest !== undefined && nativeManifest !== null) {
    if (typeof nativeManifest !== 'object' || Array.isArray(nativeManifest)) {
      throw new PackParseError(`${NATIVE_MANIFEST} must be a JSON object`, 'manifest.invalid')
    }
    if (nativeManifest.schemaVersion === undefined) {
      throw new PackParseError(`${NATIVE_MANIFEST}: "schemaVersion" is required`, 'manifest.invalid')
    }
    if (nativeManifest.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
      throw new PackParseError(
        `${NATIVE_MANIFEST}: unsupported schemaVersion ${JSON.stringify(nativeManifest.schemaVersion)} (supported: ${SUPPORTED_SCHEMA_VERSION})`,
        'manifest.unsupported-version',
      )
    }
  }

  const declared = (nativeManifest?.capabilities ?? {})
  if (declared === null || typeof declared !== 'object' || Array.isArray(declared)) {
    throw new PackParseError(`${NATIVE_MANIFEST}: "capabilities" must be an object`, 'manifest.invalid')
  }

  const capabilities = {}
  for (const key of CAPABILITY_KEYS) {
    const override = declared?.[key]
    const enabled = override?.enabled !== false
    const paths = resolveCapabilityPaths(key, override, warnings)
    const resolved = []
    for (const relative of paths) {
      const absolute = await resolveInside(realRoot, relative, { mustExist: false })
      if (absolute === undefined) {
        diagnostics.push(diagnostic('capability.invalid', `${key}: path escapes the pack root: ${relative}`))
        continue
      }
      resolved.push(absolute)
    }
    capabilities[key] = { enabled, paths: resolved, declared: override !== undefined }
  }

  for (const key of Object.keys(declared ?? {})) {
    if (!CAPABILITY_KEYS.includes(key)) {
      warnings.push(diagnostic('manifest.invalid', `${NATIVE_MANIFEST}: unknown capability "${key}" ignored`, { severity: 'warning' }))
    }
  }
  const knownTopLevel = new Set(['schemaVersion', 'capabilities', 'meta', 'trustFiles', '$schema'])
  for (const key of Object.keys(nativeManifest ?? {})) {
    if (!knownTopLevel.has(key)) {
      warnings.push(diagnostic('manifest.invalid', `${NATIVE_MANIFEST}: unknown field "${key}" ignored`, { severity: 'warning' }))
    }
  }

  const trustFiles = []
  if (nativeManifest?.trustFiles !== undefined) {
    if (!Array.isArray(nativeManifest.trustFiles)) {
      throw new PackParseError(`${NATIVE_MANIFEST}: "trustFiles" must be an array`, 'manifest.invalid')
    }
    for (const entry of nativeManifest.trustFiles) {
      if (typeof entry !== 'string') {
        diagnostics.push(diagnostic('capability.invalid', 'trustFiles: entries must be strings'))
        continue
      }
      const absolute = await resolveInside(realRoot, entry)
      if (absolute === undefined) {
        diagnostics.push(diagnostic('capability.invalid', `trustFiles: path escapes the pack root: ${entry}`))
        continue
      }
      trustFiles.push(absolute)
    }
  }

  const meta = nativeManifest?.meta !== undefined && typeof nativeManifest.meta === 'object' && nativeManifest.meta !== null
    ? nativeManifest.meta
    : {}
  const displayName = nonEmptyString(meta.title)
    ? meta.title
    : nonEmptyString(pluginJson.name)
      ? pluginJson.name
      : path.basename(realRoot)

  // `meta.icon` is presentation-only (SPEC §4): accept it, resolve it inside
  // the pack, and report a missing/escaping icon as a warning rather than
  // refusing the pack. Downstream surfaces print the path and its existence.
  const icon = await resolvePackIcon(realRoot, meta)
  if (icon !== undefined) {
    if (icon.path === undefined) {
      warnings.push(diagnostic('capability.invalid', `meta.icon escapes the pack root: ${icon.declared}`, { severity: 'warning' }))
    } else if (!icon.exists) {
      warnings.push(diagnostic('manifest.invalid', `meta.icon does not exist: ${icon.declared}`, { severity: 'warning' }))
    }
  }

  const resolvedId = resolvePackId(pluginJson.name, realRoot, options)
  if (resolvedId.conflict !== undefined) {
    diagnostics.push(diagnostic(
      'pack.id-conflict',
      `pack id "${resolvedId.candidate}" (from plugin.json.name "${pluginJson.name}") is already used by ` +
        `${resolvedId.conflict.owner}; using "${resolvedId.id}" for this pack`,
      { severity: 'warning' },
    ))
  }
  const id = resolvedId.id
  const fingerprint = await fingerprintPack({ root: realRoot, capabilities, trustFiles })

  return {
    id,
    name: displayName,
    manifestName: pluginJson.name,
    root: realRoot,
    pluginJson,
    nativeManifest: nativeManifest ?? undefined,
    meta,
    icon,
    capabilities,
    trustFiles,
    warnings,
    diagnostics,
    fingerprint: fingerprint.fingerprint,
    files: fingerprint.files,
  }
}

/** Resolve the effective path list for one capability. */
function resolveCapabilityPaths(key, override, warnings) {
  const single = typeof override?.path === 'string' ? [override.path] : []
  const many = Array.isArray(override?.paths) ? override.paths.map((entry) => String(entry)) : []
  if (single.length > 0 && many.length > 0) {
    warnings.push(diagnostic('manifest.invalid', `${key}: both "path" and "paths" were given; "paths" wins`, { severity: 'warning' }))
    return many
  }
  if (many.length > 0) return many
  if (single.length > 0) return single
  const fallback = DEFAULT_CAPABILITY_PATHS[key]
  return Array.isArray(fallback) ? [...fallback] : [fallback]
}

/**
 * `packId` rules: lowercase the manifest name, replace non `[a-z0-9-]` runs
 * with `-`, trim dashes, then disambiguate a clash with a path hash.
 *
 * @returns `{ id, candidate, conflict? }` where `conflict` names the pack
 *   already holding `candidate` (SPEC §3 step 3 / §6.6)
 */
export function resolvePackId(name, root, options = {}) {
  const base = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  const candidate = base === '' ? `pack-${shortPathHash(root)}` : base
  const existing = options.existingIds instanceof Map ? options.existingIds : new Map()
  const owner = existing.get(candidate)
  if (owner === undefined || owner === root) return { id: candidate, candidate }
  const id = `${candidate}-${shortPathHash(root)}`
  return { id, candidate, conflict: { id: candidate, owner } }
}

/** The id half of {@link resolvePackId}. */
export function assignPackId(name, root, options = {}) {
  return resolvePackId(name, root, options).id
}

/**
 * Resolve `meta.icon` for display.
 *
 * @returns `{ declared, path, exists }` when declared; `path` is `undefined`
 *   when the path escapes the pack root
 */
export async function resolvePackIcon(root, meta) {
  const declared = typeof meta?.icon === 'string' ? meta.icon.trim() : ''
  if (declared === '') return undefined
  const absolute = await resolveInside(root, declared, { mustExist: false })
  if (absolute === undefined) return { declared, path: undefined, exists: false }
  return { declared, path: normalizePath(absolute), exists: await isFile(absolute) }
}

/** The file set fed into the fingerprint, per the specification. */
export async function fingerprintPack({ root, capabilities, trustFiles }) {
  const relative = new Set([ROOT_MANIFEST])
  if (await isFile(path.join(root, NATIVE_MANIFEST))) relative.add(NATIVE_MANIFEST)
  for (const absolute of capabilities.mcp.paths) {
    const rel = path.relative(root, absolute)
    if (rel !== '' && !rel.startsWith('..')) relative.add(rel.split(path.sep).join('/'))
  }
  relative.add(NATIVE_MANIFEST)
  const nativeRoot = path.join(root, NATIVE_DIR)
  if (await isDirectory(nativeRoot)) {
    for (const file of await listFilesRecursive(nativeRoot)) {
      const rel = path.relative(root, file)
      if (rel !== '' && !rel.startsWith('..')) relative.add(rel.split(path.sep).join('/'))
    }
  }
  for (const absolute of trustFiles) {
    const rel = path.relative(root, absolute)
    if (rel !== '' && !rel.startsWith('..')) relative.add(rel.split(path.sep).join('/'))
  }
  return fingerprintFiles(root, [...relative])
}

/** Stable diagnostic key for one pack id. */
export function packIdentity(parsed) {
  return { id: parsed.id, name: parsed.name, path: normalizePath(parsed.root) }
}

/** Display-safe summary of a parsed pack without its raw manifests. */
export function describePack(parsed) {
  return {
    id: parsed.id,
    name: parsed.name,
    path: normalizePath(parsed.root),
    title: parsed.name,
    description: typeof parsed.meta.description === 'string' ? parsed.meta.description : parsed.pluginJson.description,
    version: typeof parsed.pluginJson.version === 'string' ? parsed.pluginJson.version : undefined,
    icon: parsed.icon,
    capabilities: Object.fromEntries(Object.entries(parsed.capabilities).map(([key, value]) => [key, value.enabled])),
  }
}

/** Re-export the shasum helper for callers that need a one-off digest. */
export { sha256 }
