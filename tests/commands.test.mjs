/**
 * Command discovery, validation and `$ARGUMENTS` rendering.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { DspackManager } from '../lib/loader.js'
import { parsePack } from '../lib/manifest.js'
import {
  discoverCommands,
  readCommandFile,
  registerCommand,
  renderCommand,
} from '../lib/commands.js'
import {
  commandMarkdown,
  createFakeCtx,
  makePack,
  recordFor,
  skillMarkdown,
  tempDir,
  writeFiles,
} from './helpers.mjs'

test('renderCommand expands $ARGUMENTS, positional args and $$', () => {
  assert.equal(renderCommand('Review $ARGUMENTS now', 'src/a.ts src/b.ts'), 'Review src/a.ts src/b.ts now')
  assert.equal(renderCommand('$1/$2', 'one two three'), 'one/two')
  assert.equal(renderCommand('literal $$ and $ARGUMENTS', 'x'), 'literal $ and x')
  assert.equal(renderCommand('missing $3', 'one two'), 'missing $3')
  assert.equal(renderCommand('no args $ARGUMENTS', ''), 'no args ')
})

test('readCommandFile validates name, description and body', async (t) => {
  const root = await makePack(t, { name: 'commands' })
  await writeFiles(root, {
    'cmd/ok.md': commandMarkdown('ok', { hint: '<target>' }),
  })
  const ok = await readCommandFile(path.join(root, 'cmd/ok.md'), 'ok')
  assert.equal(ok.command.name, 'ok')
  assert.equal(ok.command.hint, '<target>')
  assert.match(ok.command.template, /Run \$ARGUMENTS now\./)

  await writeFiles(root, {
    'cmd/mismatch.md': commandMarkdown('other'),
  })
  const mismatch = await readCommandFile(path.join(root, 'cmd/mismatch.md'), 'mismatch')
  assert.match(mismatch.error, /must equal the file name/)

  await writeFiles(root, {
    'cmd/empty.md': '---\nname: empty\ndescription: Empty\n---\n',
  })
  const empty = await readCommandFile(path.join(root, 'cmd/empty.md'), 'empty')
  assert.match(empty.error, /body is empty/)
})

test('discoverCommands scans one level, sorts and diagnoses bad file names', async (t) => {
  const root = await makePack(t, { name: 'commands' })
  await writeFiles(root, {
    'com.deepseek.dsh/commands/b.md': commandMarkdown('b'),
    'com.deepseek.dsh/commands/a.md': commandMarkdown('a'),
    'com.deepseek.dsh/commands/Bad Name.md': commandMarkdown('bad-name'),
  })
  const discovered = await discoverCommands([path.join(root, 'com.deepseek.dsh/commands')])
  assert.deepEqual(discovered.commands.map((command) => command.name), ['a', 'b'])
  assert.ok(discovered.diagnostics.some((entry) => /must match \[a-z0-9_-\]\+/.test(entry.message)))
})

test('registerCommand appends a rendered user turn', async (t) => {
  const root = await makePack(t, { name: 'commands' })
  await writeFiles(root, {
    'com.deepseek.dsh/commands/review.md': commandMarkdown('review', { body: 'Review $ARGUMENTS.' }),
  })
  const read = await readCommandFile(path.join(root, 'com.deepseek.dsh/commands/review.md'), 'review')
  const { ctx, registry } = createFakeCtx()
  const dispose = registerCommand(ctx, read.command, 'commands')
  assert.ok(registry.commands.has('review'))

  const followups = []
  const result = registry.commands.get('review').handler({
    rawInput: 'src/a.ts',
    agent: { followup: (message) => followups.push(message) },
  })
  assert.equal(result.kind, 'success')
  assert.equal(followups.length, 1)
  assert.equal(followups[0].role, 'user')
  assert.equal(followups[0].content[0].text.trim(), 'Review src/a.ts.')
  dispose()
  assert.equal(registry.commands.has('review'), false)
})

/**
 * Start one manager over a single skill-only pack and return its command table.
 * @returns the manager plus the fake host's recorded command definitions.
 */
async function setupSlashCommands(t) {
  const home = await tempDir(t)
  const registryPath = path.join(home, 'dspack', 'registry.json')
  const root = await makePack(t, { name: 'alpha', files: { 'skills/one/SKILL.md': skillMarkdown('one') } })
  const parsed = await parsePack(root)
  await writeFiles(home, { 'dspack/registry.json': { version: 1, packs: [recordFor(parsed, { skills: true })] } })
  const { ctx, registry } = createFakeCtx()
  const manager = new DspackManager(ctx, { dshHome: home, registryPath })
  t.after(() => manager.dispose())
  await manager.start()
  return { manager, registry }
}

test('the loader registers /dspack and every hyphen alias', async (t) => {
  const { registry } = await setupSlashCommands(t)
  assert.deepEqual([...registry.commands.keys()].sort(), [
    'dspack',
    'dspack-add',
    'dspack-delegate',
    'dspack-disable',
    'dspack-enable',
    'dspack-list',
    'dspack-remove',
    'dspack-rescan',
    'dspack-status',
  ])
})

test('rescan without a packId rescans everything, whatever whitespace arrives', async (t) => {
  const { registry } = await setupSlashCommands(t)
  const rescan = registry.commands.get('dspack-rescan').handler
  // A composer may append one space after a menu-picked command; that must be
  // the same request as the bare command, not `no dspack pack with id " "`.
  for (const rawInput of ['', ' ', '  ', '\t']) {
    const result = await rescan({ rawInput, agent: {} })
    assert.equal(result.kind, 'success', JSON.stringify(rawInput))
    assert.match(result.text, /re-scanned/)
  }
  const byId = await rescan({ rawInput: ' alpha ', agent: {} })
  assert.equal(byId.kind, 'success')
  assert.match(byId.text, /alpha/)
})

test('/dspack rescan is the same request as the alias', async (t) => {
  const { registry } = await setupSlashCommands(t)
  const dispatch = registry.commands.get('dspack').handler
  for (const rawInput of ['rescan', 'rescan ', ' rescan ']) {
    const result = await dispatch({ rawInput, agent: {} })
    assert.equal(result.kind, 'success', JSON.stringify(rawInput))
    assert.match(result.text, /re-scanned/)
  }
})
