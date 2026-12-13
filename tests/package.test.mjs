/**
 * Package metadata: the compatibility declaration and published entry points.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { readJson } from './helpers.mjs'

const packageRoot = path.resolve(import.meta.dirname, '..')

test('package declares the DSH compatibility range', async () => {
  const manifest = await readJson(path.join(packageRoot, 'package.json'))
  // The running Desktop release is 0.3.0-rc.1; the range starts there so a
  // prerelease suffix is matched exactly, and ^ also accepts 0.3.0 and later
  // 0.3.x releases.
  assert.equal(manifest.engines.dsh, '^0.3.0-rc.1')
  assert.match(manifest.engines.node, /^>=22\.8\.0$/)
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
})

test('package exports the plugin, the gate and the icon', async () => {
  const manifest = await readJson(path.join(packageRoot, 'package.json'))
  assert.equal(manifest.exports['.'], './index.js')
  assert.equal(manifest.exports['./gate'], './gate.js')
  assert.equal(manifest.exports['./icon'], './icon.svg')
  assert.ok(manifest.files.includes('CHANGELOG.md'))
  assert.ok(manifest.files.includes('docs/*.md'))
})

test('npm test runs every suite file on Node 22 and newer', async () => {
  const manifest = await readJson(path.join(packageRoot, 'package.json'))
  // No --test-isolation flag: Node 22 rejects it ("bad option"), and the suite
  // keeps no cross-file state, so the default one-process-per-file is correct.
  assert.match(manifest.scripts.test, /^node --test tests\/\*\.test\.mjs$/)
  assert.equal(manifest.scripts['test:isolated'], undefined)
})
