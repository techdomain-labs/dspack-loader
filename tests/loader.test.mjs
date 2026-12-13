/**
 * Manager-level behavior on a fake host context: cross-pack skill conflicts,
 * pack-id conflicts, enable/disable, re-registration diffs and icon display.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { DspackManager } from '../lib/loader.js'
import { parsePack } from '../lib/manifest.js'
import { renderStatus } from '../lib/tools.js'
import {
  answerConfirm,
  answerTrust,
  agentMarkdown,
  commandMarkdown,
  createFakeCtx,
  makePack,
  recordFor,
  skillMarkdown,
  tempDir,
  writeFiles,
  readJson,
} from './helpers.mjs'

async function setupManager(t, records, { ask } = {}) {
  const home = await tempDir(t)
  const registryPath = path.join(home, 'dspack', 'registry.json')
  await writeFiles(home, { 'dspack/registry.json': { version: 1, packs: records } })
  const { ctx, registry, requests } = createFakeCtx({ ask })
  const manager = new DspackManager(ctx, { dshHome: home, registryPath })
  t.after(() => manager.dispose())
  await manager.start()
  return { manager, ctx, registry, requests, home, registryPath }
}

function firstQuestionDetail(request) {
  return request?.questions?.[0]?.detail ?? ''
}

test('a later-loaded pack loses a same-named skill and the diagnostic names both packs', async (t) => {
  const alphaRoot = await makePack(t, {
    name: 'alpha',
    files: {
      'skills/shared/SKILL.md': skillMarkdown('shared'),
      'skills/alpha-only/SKILL.md': skillMarkdown('alpha-only'),
    },
  })
  const betaRoot = await makePack(t, {
    name: 'beta',
    files: {
      'skills/shared/SKILL.md': skillMarkdown('shared'),
      'skills/beta-only/SKILL.md': skillMarkdown('beta-only'),
    },
  })
  const alpha = await parsePack(alphaRoot)
  const beta = await parsePack(betaRoot)
  const { manager, registry } = await setupManager(t, [
    recordFor(alpha, { skills: true }),
    recordFor(beta, { skills: true }),
  ], {
    ask: (request) => request.questions[0].id === 'confirm' ? answerConfirm('Remove') : answerTrust([]),
  })

  const betaState = manager.states.get('beta')
  assert.equal(betaState.status, 'ok')
  const conflict = betaState.diagnostics.find((entry) => entry.code === 'capability.conflict')
  assert.ok(conflict, 'expected capability.conflict on the later pack')
  assert.match(conflict.message, /"shared"/)
  assert.match(conflict.message, /alpha/)
  assert.ok(conflict.message.includes(alpha.root.split(path.sep).join('/')))

  const alphaNames = (await registry.skills.get('dspack:alpha').list()).candidates.map((entry) => entry.name)
  const betaNames = (await registry.skills.get('dspack:beta').list()).candidates.map((entry) => entry.name)
  assert.deepEqual(alphaNames, ['alpha-only', 'shared'])
  assert.deepEqual(betaNames, ['beta-only'])
  assert.equal(betaState.counts.skills, 1)

  // Dropping the owner and re-scanning the later pack makes its declaration
  // available again.
  await manager.removePack('alpha', { agent: {} })
  await manager.rescanPacks('beta')
  const after = (await registry.skills.get('dspack:beta').list()).candidates.map((entry) => entry.name)
  assert.deepEqual(after, ['beta-only', 'shared'])
})

test('a pack id conflict is diagnosed and the later pack gets a hashed id', async (t) => {
  const firstRoot = await makePack(t, { name: 'same' })
  const secondRoot = await makePack(t, { name: 'same' })
  const first = await parsePack(firstRoot)
  const second = await parsePack(secondRoot, {
    existingIds: new Map([['same', first.root.split(path.sep).join('/')]]),
  })
  assert.notEqual(second.id, 'same')
  assert.match(second.id, /^same-[0-9a-f]{4}$/)

  const { manager } = await setupManager(t, [
    recordFor(first, {}),
    recordFor(second, {}),
  ])
  const state = manager.states.get(second.id)
  assert.ok(state, 'expected the hashed id to survive reconciliation')
  const diagnostic = state.diagnostics.find((entry) => entry.code === 'pack.id-conflict')
  assert.ok(diagnostic, 'expected pack.id-conflict')
  assert.ok(diagnostic.message.includes(first.root.split(path.sep).join('/')))
  assert.ok(diagnostic.message.includes(second.id))
})

test('enable and disable unload and reload without deleting the record', async (t) => {
  const root = await makePack(t, {
    name: 'toggle',
    files: { 'skills/one/SKILL.md': skillMarkdown('one') },
  })
  const parsed = await parsePack(root)
  const { manager, registry, registryPath } = await setupManager(t, [recordFor(parsed, { skills: true })])
  assert.equal(manager.states.get('toggle').status, 'ok')
  assert.ok(registry.skills.has('dspack:toggle'))

  const disabled = await manager.setEnabled('toggle', false)
  assert.equal(disabled.changed, true)
  assert.equal(disabled.status, 'disabled')
  assert.equal(manager.states.get('toggle').status, 'disabled')
  assert.equal(manager.states.get('toggle').counts.skills, 0)
  assert.equal(registry.skills.has('dspack:toggle'), false)
  assert.equal((await readJson(registryPath)).packs[0].enabled, false)
  assert.equal(manager.listPacks().packs[0].enabled, false)
  assert.match(manager.formatList(), /\[disabled\]/)

  const againDisabled = await manager.setEnabled('toggle', false)
  assert.equal(againDisabled.changed, false)
  assert.match(againDisabled.text, /already disabled/)

  const enabled = await manager.setEnabled('toggle', true)
  assert.equal(enabled.changed, true)
  assert.equal(enabled.status, 'ok')
  assert.equal(manager.states.get('toggle').counts.skills, 1)
  assert.ok(registry.skills.has('dspack:toggle'))
  assert.equal((await readJson(registryPath)).packs[0].enabled, true)

  const again = await manager.setEnabled('toggle', true)
  assert.equal(again.changed, false)
  assert.match(again.text, /already enabled/)
})

test('re-adding a changed pack shows a surface diff and a grant change', async (t) => {
  const root = await makePack(t, {
    name: 'evolving',
    files: { 'skills/one/SKILL.md': skillMarkdown('one') },
  })
  const home = await tempDir(t)
  const registryPath = path.join(home, 'dspack', 'registry.json')
  let selection = ['skills']
  const { ctx, registry, requests } = createFakeCtx({
    ask: () => answerTrust(selection),
  })
  const manager = new DspackManager(ctx, { dshHome: home, registryPath })
  t.after(() => manager.dispose())
  await manager.start()

  const first = await manager.addPack(root, { agent: {} })
  assert.equal(first.status, 'ok')
  assert.equal(manager.states.get('evolving').record.capabilities.commands, false)
  assert.doesNotMatch(first.text, /grants changed:/)

  await writeFiles(root, {
    'skills/two/SKILL.md': skillMarkdown('two'),
    'com.deepseek.dsh/commands/go.md': '---\nname: go\ndescription: Go\n---\n\nGo $ARGUMENTS.\n',
  })

  selection = ['skills', 'commands']
  const second = await manager.addPack(root, { agent: {} })
  const detail = firstQuestionDetail(requests.at(-1))
  assert.match(detail, /Changes since the previous registration:/)
  assert.match(detail, /\+ skills: two/)
  assert.match(detail, /\+ commands: \/go/)
  assert.match(detail, /fingerprint: sha256:.+ -> sha256:.+/)
  assert.match(detail, /Currently granted: skills/)
  assert.match(second.text, /grants changed: \+commands/)
  assert.equal(manager.states.get('evolving').counts.commands, 1)
  assert.equal(registry.commands.has('go'), true)
})

test('re-add with an empty selection keeps the previous grant', async (t) => {
  const root = await makePack(t, { name: 'keep-grants', files: { 'skills/one/SKILL.md': skillMarkdown('one') } })
  const home = await tempDir(t)
  const registryPath = path.join(home, 'dspack', 'registry.json')
  let selection = ['skills', 'commands']
  const { ctx } = createFakeCtx({ ask: () => answerTrust(selection) })
  const manager = new DspackManager(ctx, { dshHome: home, registryPath })
  t.after(() => manager.dispose())
  await manager.start()
  await manager.addPack(root, { agent: {} })
  assert.equal(manager.states.get('keep-grants').record.capabilities.commands, true)

  selection = []
  await manager.addPack(root, { agent: {} })
  assert.equal(manager.states.get('keep-grants').record.capabilities.commands, true)
  assert.equal(manager.states.get('keep-grants').record.capabilities.skills, true)
})

test('list and status text show a declared icon and its existence', async (t) => {
  const root = await makePack(t, {
    name: 'with-icon',
    manifest: { meta: { icon: './icon.svg' } },
    files: { 'icon.svg': '<svg />', 'skills/one/SKILL.md': skillMarkdown('one') },
  })
  const parsed = await parsePack(root)
  const { manager, registry } = await setupManager(t, [recordFor(parsed, { skills: true })])

  const listText = manager.formatList()
  assert.match(listText, /icon: .*icon\.svg \(present\)/)
  const statusText = manager.formatStatus('with-icon')
  assert.match(statusText, /icon: .*icon\.svg \(present\)/)
  assert.equal(manager.packStatus('with-icon').pack.icon.exists, true)

  const rendered = registry.tools.get('dspack_list').output.render({}, manager.listPacks())
  assert.match(rendered[0].text, /icon: .*icon\.svg \(present\)/)
})

test('status detail lists skills, commands and hooks, not only MCP servers and agents', async (t) => {
  const root = await makePack(t, {
    name: 'all-caps',
    files: {
      'skills/one/SKILL.md': skillMarkdown('one'),
      'skills/two/SKILL.md': skillMarkdown('two'),
      'com.deepseek.dsh/agents/helper.agent.md': agentMarkdown('helper'),
      'com.deepseek.dsh/commands/go.md': commandMarkdown('go'),
      'com.deepseek.dsh/hooks/hooks.json': {
        version: 1,
        hooks: { 'session/created': [{ command: 'node hook.mjs' }] },
      },
    },
  })
  const parsed = await parsePack(root)
  const { manager } = await setupManager(t, [
    recordFor(parsed, { skills: true, agents: true, commands: true, hooks: true }),
  ])

  const pack = manager.packStatus('all-caps').pack
  assert.deepEqual(pack.skills, ['one', 'two'])
  assert.deepEqual(pack.agents.map((agent) => agent.name), ['helper'])
  assert.deepEqual(pack.commands, ['go'])
  assert.deepEqual(pack.hooks.map((hook) => `${hook.event}: ${hook.command}`), ['session/created: node hook.mjs'])

  const text = renderStatus({ pack })
  assert.match(text, /skills \(2\):\n  - one\n  - two/)
  assert.match(text, /agents \(1\):/)
  assert.match(text, /commands \(1\):\n  - \/go/)
  assert.match(text, /hooks \(1\):\n  - session\/created: node hook\.mjs/)

  const commandText = manager.formatStatus('all-caps')
  assert.match(commandText, /skill: one/)
  assert.match(commandText, /command: \/go/)
  assert.match(commandText, /hook: session\/created: node hook\.mjs/)
})

test('the panel path inspects a directory without registering it', async (t) => {
  const root = await makePack(t, {
    name: 'inspected',
    files: {
      'skills/one/SKILL.md': skillMarkdown('one'),
      'com.deepseek.dsh/commands/go.md': commandMarkdown('go'),
    },
  })
  const { manager } = await setupManager(t, [])

  const inspection = await manager.inspectPack(root)
  assert.equal(inspection.id, 'inspected')
  assert.equal(inspection.registered, false)
  assert.equal(inspection.idConflict, null)
  assert.deepEqual(inspection.defaults, ['skills', 'agents', 'mcp-http'])
  assert.match(inspection.preview, /Pack: inspected \(inspected\)/)
  assert.match(inspection.preview, /Skills \(1\): one/)
  assert.match(inspection.preview, /Commands \(1\): \/go/)
  // Nothing was registered by inspecting.
  assert.equal(manager.states.has('inspected'), false)
})

test('the panel path registers the grant it was given and records who granted it', async (t) => {
  const root = await makePack(t, {
    name: 'panel-added',
    files: { 'skills/one/SKILL.md': skillMarkdown('one'), 'com.deepseek.dsh/commands/go.md': commandMarkdown('go') },
  })
  const { manager, registry } = await setupManager(t, [])

  const result = await manager.registerPack(root, ['skills', 'commands'])
  assert.equal(result.id, 'panel-added')
  const record = manager.states.get('panel-added').record
  assert.equal(record.capabilities.skills, true)
  assert.equal(record.capabilities.commands, true)
  assert.equal(record.capabilities['mcp-stdio'], false)
  assert.equal(record.trust.grantedBy, 'web-panel')
  assert.equal(registry.commands.has('go'), true)

  // An unknown capability list falls back to the existing grant.
  await manager.registerPack(root, [])
  const again = manager.states.get('panel-added').record
  assert.equal(again.capabilities.skills, true)
  assert.equal(again.capabilities.commands, true)
})

test('inspecting an already registered pack reports its diff and current grants', async (t) => {
  const root = await makePack(t, { name: 're-inspect', files: { 'skills/one/SKILL.md': skillMarkdown('one') } })
  const parsed = await parsePack(root)
  const { manager } = await setupManager(t, [recordFor(parsed, { skills: true, commands: true })])
  const inspection = await manager.inspectPack(root)
  assert.equal(inspection.registered, true)
  assert.deepEqual(inspection.defaults, ['skills', 'commands'])
  assert.equal(typeof inspection.diff, 'string')
  assert.match(inspection.diff, /no changes/)
})

test('forgetPack unloads the pack and persists the removal', async (t) => {
  const root = await makePack(t, { name: 'removable', files: { 'skills/one/SKILL.md': skillMarkdown('one') } })
  const parsed = await parsePack(root)
  const { manager, registry, registryPath } = await setupManager(t, [recordFor(parsed, { skills: true })])
  assert.equal(registry.skills.has('dspack:removable'), true)

  const result = await manager.forgetPack('removable')
  assert.equal(result.removed, true)
  assert.equal(manager.states.has('removable'), false)
  assert.equal(registry.skills.has('dspack:removable'), false)
  assert.deepEqual((await readJson(registryPath)).packs, [])
  await assert.rejects(() => manager.forgetPack('removable'), /no dspack pack with id/)
})
