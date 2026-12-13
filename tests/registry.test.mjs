/**
 * Registry normalization, corruption recovery and atomic round-trip.
 */

import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import {
  REGISTRY_VERSION,
  defaultRegistryPath,
  loadRegistry,
  normalizeRecord,
  resolveDshHome,
  saveRegistry,
} from '../lib/registry.js'
import { readJson, tempDir, writeFiles } from './helpers.mjs'

test('normalizeRecord fills defaults and normalizes paths', () => {
  const target = path.resolve('packs', 'acme')
  const record = normalizeRecord({
    id: 'acme',
    path: target,
    capabilities: { skills: true, hooks: true },
    trust: { fingerprint: 'sha256:x' },
  }, 0)
  assert.equal(record.name, 'acme')
  assert.equal(record.enabled, true)
  assert.equal(record.path, target.split(path.sep).join('/'))
  assert.equal(record.capabilities.skills, true)
  assert.equal(record.capabilities.hooks, true)
  assert.equal(record.capabilities['mcp-stdio'], false)
  assert.equal(record.trust.fingerprint, 'sha256:x')
  assert.equal(record.trust.grantedBy, 'user')
})

test('normalizeRecord rejects records without id or path', () => {
  assert.throws(() => normalizeRecord({ path: 'E:/x' }, 0), /id must be a non-empty string/)
  assert.throws(() => normalizeRecord({ id: 'x' }, 1), /path must be a non-empty string/)
  assert.throws(() => normalizeRecord(null, 2), /must be an object/)
})

test('resolveDshHome honors DSH_HOME and falls back to ~/.dsh', () => {
  // A platform-absolute path: a Windows drive letter would be relative on POSIX.
  const home = path.resolve('dsh-home')
  assert.equal(resolveDshHome({ DSH_HOME: home }), home)
  assert.match(resolveDshHome({}), /[\\/]\.dsh$/)
  assert.equal(defaultRegistryPath(home), path.join(home, 'dspack', 'registry.json'))
})

test('loadRegistry returns an empty table for a missing file', async (t) => {
  const directory = await tempDir(t)
  const file = path.join(directory, 'missing', 'registry.json')
  const loaded = await loadRegistry(file)
  assert.deepEqual(loaded.packs, [])
  assert.equal(loaded.existed, false)
  assert.equal(loaded.version, REGISTRY_VERSION)
})

test('loadRegistry backs up a corrupt file and keeps the diagnostics', async (t) => {
  const directory = await tempDir(t)
  const file = path.join(directory, 'registry.json')
  await writeFiles(directory, { 'registry.json': '{ not json' })
  const loaded = await loadRegistry(file)
  assert.deepEqual(loaded.packs, [])
  const backup = loaded.diagnostics.find((entry) => entry.code === 'registry.invalid')
  assert.ok(backup)
  const entries = await readdir(directory)
  assert.ok(entries.some((entry) => entry.startsWith('registry.json.corrupt-')))
})

test('saveRegistry and loadRegistry round-trip', async (t) => {
  const directory = await tempDir(t)
  const file = path.join(directory, 'nested', 'registry.json')
  const packPath = path.resolve('pack-a')
  const storedPath = packPath.split(path.sep).join('/')
  await saveRegistry(file, [normalizeRecord({ id: 'a', path: packPath }, 0)])
  const onDisk = await readJson(file)
  assert.equal(onDisk.version, REGISTRY_VERSION)
  assert.equal(onDisk.packs[0].id, 'a')
  const loaded = await loadRegistry(file)
  assert.equal(loaded.packs.length, 1)
  assert.equal(loaded.packs[0].path, storedPath)
})
