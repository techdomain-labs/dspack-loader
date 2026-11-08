/**
 * dspack registration records: `$DSH_HOME/dspack/registry.json`.
 *
 * The file is loader-owned state, not part of the DSH profile composition.
 * Writes are atomic; a corrupt file is moved aside and the loader starts from
 * an empty table, keeping the failure visible as a diagnostic.
 *
 * @module @techdomain-ai/dspack-loader/lib/registry
 */

import { existsSync, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { asError, atomicWriteJson, normalizePath, readJsonIfExists } from './util.js'
import { DEFAULT_TRUST } from './manifest.js'

/** Registry envelope version. */
export const REGISTRY_VERSION = 1

/** Resolve `$DSH_HOME`, falling back to `~/.dsh` like the launcher does. */
export function resolveDshHome(env = process.env) {
  const configured = env.DSH_HOME
  if (typeof configured === 'string' && configured.trim() !== '') return path.resolve(configured)
  return path.join(os.homedir(), '.dsh')
}

/** Default registry file path for one home directory. */
export function defaultRegistryPath(home = resolveDshHome()) {
  return path.join(home, 'dspack', 'registry.json')
}

/** One registration record normalized to the documented shape. */
export function normalizeRecord(raw, index) {
  if (raw === null || typeof raw !== 'object') throw new Error(`packs[${index}] must be an object`)
  if (typeof raw.id !== 'string' || raw.id === '') throw new Error(`packs[${index}].id must be a non-empty string`)
  if (typeof raw.path !== 'string' || raw.path === '') throw new Error(`packs[${index}].path must be a non-empty string`)
  const capabilities = typeof raw.capabilities === 'object' && raw.capabilities !== null ? raw.capabilities : {}
  const merged = { ...DEFAULT_TRUST }
  for (const key of Object.keys(DEFAULT_TRUST)) {
    if (typeof capabilities[key] === 'boolean') merged[key] = capabilities[key]
  }
  const trust = typeof raw.trust === 'object' && raw.trust !== null ? raw.trust : {}
  const files = trust.files !== null && typeof trust.files === 'object' && !Array.isArray(trust.files) ? { ...trust.files } : undefined
  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : raw.id,
    path: normalizePath(raw.path),
    enabled: raw.enabled !== false,
    capabilities: merged,
    trust: {
      fingerprint: typeof trust.fingerprint === 'string' ? trust.fingerprint : undefined,
      files,
      grantedAt: typeof trust.grantedAt === 'string' ? trust.grantedAt : undefined,
      grantedBy: typeof trust.grantedBy === 'string' ? trust.grantedBy : 'user',
    },
  }
}

/**
 * Load the registry. A missing file yields an empty table; a corrupt one is
 * backed up beside itself and reported through `diagnostics`.
 */
export async function loadRegistry(file) {
  const diagnostics = []
  if (!existsSync(file)) return { version: REGISTRY_VERSION, packs: [], diagnostics, existed: false }
  let parsed
  let backup
  try {
    parsed = await readJsonIfExists(file)
  } catch (error) {
    parsed = undefined
    backup = `${file}.corrupt-${Date.now()}`
    await fsp.rename(file, backup).catch(() => {
      backup = undefined
    })
    diagnostics.push({
      code: 'registry.invalid',
      severity: 'error',
      message: backup === undefined
        ? `registry is unreadable: ${asError(error).message}`
        : `registry is corrupt; backed up to ${backup} and started empty (${asError(error).message})`,
    })
  }
  if (parsed === undefined) {
    return { version: REGISTRY_VERSION, packs: [], diagnostics, existed: true, ...(backup === undefined ? {} : { backup }) }
  }
  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.packs)) {
    const backup = `${file}.corrupt-${Date.now()}`
    await fsp.rename(file, backup).catch(() => {})
    diagnostics.push({
      code: 'registry.invalid',
      severity: 'error',
      message: `registry is corrupt; backed up to ${backup} and started empty`,
    })
    return { version: REGISTRY_VERSION, packs: [], diagnostics, existed: true, backup }
  }
  const packs = []
  for (const [index, raw] of parsed.packs.entries()) {
    try {
      packs.push(normalizeRecord(raw, index))
    } catch (error) {
      diagnostics.push({
        code: 'registry.invalid',
        severity: 'error',
        message: `registry entry dropped: ${asError(error).message}`,
      })
    }
  }
  return { version: REGISTRY_VERSION, packs, diagnostics, existed: true }
}

/** Persist one registry table atomically. */
export async function saveRegistry(file, packs) {
  await atomicWriteJson(file, { version: REGISTRY_VERSION, packs })
}
