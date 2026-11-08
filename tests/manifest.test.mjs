/**
 * Manifest parsing, path containment, pack ids and fingerprints.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import {
  PackParseError,
  assignPackId,
  parsePack,
  resolvePackId,
  resolvePackIcon,
} from '../lib/manifest.js'
import { makePack, skillMarkdown, writeFiles } from './helpers.mjs'

test('parsePack applies documented defaults', async (t) => {
  const root = await makePack(t, {
    name: 'Acme Review',
    manifest: { meta: { title: 'Acme Review', description: 'Review helpers' } },
    files: {
      'skills/one/SKILL.md': skillMarkdown('one'),
      'skills/two.md': skillMarkdown('two'),
      'mcp.json': { mcpServers: { echo: { command: 'node', args: ['server.mjs'] } } },
    },
  })
  const parsed = await parsePack(root)

  assert.equal(parsed.id, 'acme-review')
  assert.equal(parsed.name, 'Acme Review')
  assert.equal(parsed.meta.description, 'Review helpers')
  assert.equal(parsed.capabilities.skills.enabled, true)
  assert.deepEqual(parsed.capabilities.skills.paths.map((entry) => path.basename(entry)), ['skills'])
  assert.equal(parsed.capabilities.mcp.paths.length, 1)
  assert.match(parsed.fingerprint, /^sha256:[0-9a-f]{64}$/)
  assert.ok(Object.keys(parsed.files).includes('plugin.json'))
  assert.ok(Object.keys(parsed.files).includes('com.deepseek.dsh/manifest.json'))
  assert.deepEqual(parsed.diagnostics, [])
})

test('parsePack rejects a missing plugin.json', async (t) => {
  const root = await makePack(t, {})
  await writeFiles(root, {})
  const { rm } = await import('node:fs/promises')
  await rm(path.join(root, 'plugin.json'))
  await assert.rejects(() => parsePack(root), (error) => {
    assert.ok(error instanceof PackParseError)
    assert.equal(error.code, 'manifest.invalid')
    assert.match(error.message, /missing required plugin\.json/)
    return true
  })
})

test('parsePack rejects an unsupported native schemaVersion', async (t) => {
  const root = await makePack(t, { name: 'future', manifest: { schemaVersion: 2 } })
  await writeFiles(root, { 'com.deepseek.dsh/manifest.json': { schemaVersion: 2 } })
  await assert.rejects(() => parsePack(root), (error) => {
    assert.equal(error.code, 'manifest.unsupported-version')
    return true
  })
})

test('parsePack reports a missing $schema as a warning, not an error', async (t) => {
  const root = await makePack(t, { name: 'no-schema' })
  await writeFiles(root, { 'plugin.json': { name: 'no-schema' } })
  const parsed = await parsePack(root)
  assert.equal(parsed.id, 'no-schema')
  assert.ok(parsed.warnings.some((entry) => entry.code === 'manifest.invalid' && /schema/.test(entry.message)))
})

test('parsePack refuses capability paths and trustFiles that escape the pack', async (t) => {
  const root = await makePack(t, {
    name: 'escape',
    manifest: {
      capabilities: { skills: { paths: ['../outside'] } },
      trustFiles: ['../outside/script.mjs'],
    },
  })
  const parsed = await parsePack(root)
  const codes = parsed.diagnostics.map((entry) => entry.code)
  assert.ok(codes.includes('capability.invalid'))
  assert.ok(parsed.diagnostics.some((entry) => /escapes the pack root: \.\.\/outside/.test(entry.message)))
  assert.ok(parsed.diagnostics.some((entry) => /trustFiles: path escapes/.test(entry.message)))
})

test('parsePack warns about unknown capabilities and fields', async (t) => {
  const root = await makePack(t, {
    name: 'unknowns',
    manifest: { capabilities: { teleport: { enabled: true } }, surprise: true },
  })
  const parsed = await parsePack(root)
  assert.ok(parsed.warnings.some((entry) => /unknown capability "teleport"/.test(entry.message)))
  assert.ok(parsed.warnings.some((entry) => /unknown field "surprise"/.test(entry.message)))
})

test('pack id rules normalize the manifest name', async () => {
  assert.equal(assignPackId('Acme Review', 'E:/packs/acme'), 'acme-review')
  assert.equal(assignPackId('Acme__Review!! 2', 'E:/packs/acme'), 'acme-review-2')
  assert.equal(assignPackId('!!!', 'E:/packs/acme'), `pack-${(await import('../lib/util.js')).shortPathHash('E:/packs/acme')}`)
})

test('resolvePackId appends a path hash and names the occupant', async (t) => {
  const root = await makePack(t, { name: 'acme' })
  const owner = 'E:/packs/other'
  const resolved = resolvePackId('acme', root, { existingIds: new Map([['acme', owner]]) })
  assert.notEqual(resolved.id, 'acme')
  assert.match(resolved.id, /^acme-[0-9a-f]{4}$/)
  assert.deepEqual(resolved.conflict, { id: 'acme', owner })
})

test('parsePack emits pack.id-conflict with both ids and the occupant path', async (t) => {
  const root = await makePack(t, { name: 'acme' })
  const owner = 'E:/packs/owner'
  const parsed = await parsePack(root, { existingIds: new Map([['acme', owner]]) })
  const diagnostic = parsed.diagnostics.find((entry) => entry.code === 'pack.id-conflict')
  assert.ok(diagnostic, 'expected a pack.id-conflict diagnostic')
  assert.equal(diagnostic.severity, 'warning')
  assert.match(diagnostic.message, /"acme"/)
  assert.ok(diagnostic.message.includes(parsed.id))
  assert.ok(diagnostic.message.includes(owner))
})

test('fingerprint is stable, changes with manifests, and ignores skill bodies', async (t) => {
  const root = await makePack(t, {
    name: 'stable',
    manifest: { schemaVersion: 1 },
    files: { 'skills/one/SKILL.md': skillMarkdown('one') },
  })
  const first = await parsePack(root)
  const second = await parsePack(root)
  assert.equal(first.fingerprint, second.fingerprint)

  await writeFiles(root, { 'skills/one/SKILL.md': skillMarkdown('one', 'changed body') })
  const afterSkill = await parsePack(root)
  assert.equal(first.fingerprint, afterSkill.fingerprint, 'skills/** must not invalidate trust')

  await writeFiles(root, { 'com.deepseek.dsh/manifest.json': { schemaVersion: 1, meta: { title: 'changed' } } })
  const afterManifest = await parsePack(root)
  assert.notEqual(first.fingerprint, afterManifest.fingerprint)
  assert.notEqual(first.files['com.deepseek.dsh/manifest.json'], afterManifest.files['com.deepseek.dsh/manifest.json'])
})

test('meta.icon resolves inside the pack and reports existence', async (t) => {
  const root = await makePack(t, {
    name: 'icons',
    manifest: { meta: { icon: './icon.svg' } },
    files: { 'icon.svg': '<svg />' },
  })
  const parsed = await parsePack(root)
  assert.equal(parsed.icon.exists, true)
  assert.equal(path.basename(parsed.icon.path), 'icon.svg')

  await writeFiles(root, { 'com.deepseek.dsh/manifest.json': { schemaVersion: 1, meta: { icon: './missing.svg' } } })
  const missing = await parsePack(root)
  assert.equal(missing.icon.exists, false)
  assert.ok(missing.warnings.some((entry) => /meta\.icon does not exist/.test(entry.message)))

  await writeFiles(root, { 'com.deepseek.dsh/manifest.json': { schemaVersion: 1, meta: { icon: '../outside.svg' } } })
  const escaping = await parsePack(root)
  assert.equal(escaping.icon.path, undefined)
  assert.ok(escaping.warnings.some((entry) => /meta\.icon escapes/.test(entry.message)))
})

test('resolvePackIcon returns undefined when no icon is declared', async (t) => {
  const root = await makePack(t, { name: 'no-icon' })
  assert.equal(await resolvePackIcon(root, {}), undefined)
})
