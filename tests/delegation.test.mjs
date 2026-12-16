/**
 * Delegation lifecycle: new conversations, continuing an existing one,
 * listing dspack conversations and re-injecting a cold-resumed child.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { DspackManager } from '../lib/loader.js'
import { parsePack } from '../lib/manifest.js'
import {
  agentMarkdown,
  createFakeCtx,
  makePack,
  recordFor,
  tempDir,
  writeFiles,
} from './helpers.mjs'

const PARENT = { id: 'parent-session' }
const SIGNAL = new AbortController().signal

/**
 * Start a manager over a pack with two subagent-exposed dspack agents and a
 * recording fake subagents service.
 */
async function setupDelegation(t, { subagents: extraSubagents, ctxOverrides } = {}) {
  const root = await makePack(t, {
    name: 'alpha',
    files: {
      'com.deepseek.dsh/agents/fixer.agent.md': agentMarkdown('fixer', {
        tools: ['fs'],
        body: 'You fix things.',
      }),
      'com.deepseek.dsh/agents/reviewer.agent.md': agentMarkdown('reviewer', {
        tools: ['fs'],
        body: 'You review things.',
      }),
    },
  })
  const parsed = await parsePack(root)
  const home = await tempDir(t)
  const registryPath = path.join(home, 'dspack', 'registry.json')
  await writeFiles(home, { 'dspack/registry.json': { version: 1, packs: [recordFor(parsed, { agents: true })] } })

  const calls = { starts: [], sends: [], lists: [] }
  let rows = []
  const subagents = {
    async startActivation(spec) {
      calls.starts.push(spec)
      return { childId: spec.childId, name: 'agent-1' }
    },
    async sendMessage(...args) {
      calls.sends.push(args)
      return 'message-1'
    },
    async listDescendants(rootId, signal) {
      calls.lists.push({ rootId, signal })
      return rows
    },
    ...extraSubagents,
  }
  const { ctx, registry } = createFakeCtx({ overrides: { subagents, ...ctxOverrides } })
  const manager = new DspackManager(ctx, { dshHome: home, registryPath })
  t.after(() => manager.dispose())
  await manager.start()
  return {
    manager,
    registry,
    calls,
    setRows(next) {
      rows = next
    },
  }
}

test('dspack_delegate starts a fresh spawn child for every call even with the same agent', async (t) => {
  const { manager, calls } = await setupDelegation(t)

  const first = await manager.delegate({ agent: 'alpha/fixer', prompt: 'fix one' }, { agent: PARENT, signal: SIGNAL })
  const second = await manager.delegate({ agent: 'alpha/fixer', prompt: 'fix two' }, { agent: PARENT, signal: SIGNAL })

  assert.equal(calls.starts.length, 2)
  assert.notEqual(first.subagentId, second.subagentId)
  assert.notEqual(calls.starts[0].childId, calls.starts[1].childId)
  for (const [index, call] of calls.starts.entries()) {
    assert.equal(call.provider, 'spawn')
    assert.equal(call.label, 'alpha/fixer')
    assert.equal(call.delivery, 'parent')
    assert.equal(call.maxDepth, 1)
    assert.equal(call.parent, PARENT)
    assert.deepEqual(call.prompt, [{ type: 'text', text: index === 0 ? 'fix one' : 'fix two' }])
    assert.equal(call.signal, SIGNAL)
  }
  assert.equal(first.agent, 'alpha/fixer')
  assert.equal(first.status, 'accepted')
  assert.equal(first.subagentId, calls.starts[0].childId)
  assert.equal(second.subagentId, calls.starts[1].childId)
})

test('dspack_send_message delivers to the existing conversation and returns its message id', async (t) => {
  const { manager, calls, setRows } = await setupDelegation(t)
  setRows([
    {
      kind: 'child',
      id: 'child-1',
      mode: 'continuable',
      label: 'alpha/fixer',
      name: 'agent-1',
      activity: 'inactive',
      parentId: PARENT.id,
      depth: 1,
    },
  ])

  const result = await manager.sendMessage(
    { agent: 'alpha/fixer', subagentId: 'child-1', message: 'fix it again' },
    { agent: PARENT, signal: SIGNAL },
  )

  assert.deepEqual(result, {
    subagentId: 'child-1',
    agent: 'alpha/fixer',
    status: 'accepted',
    messageId: 'message-1',
  })
  assert.equal(calls.starts.length, 0, 'continuing must not start a new child')
  assert.equal(calls.lists.length, 1)
  assert.equal(calls.lists[0].rootId, PARENT.id)
  assert.equal(calls.sends.length, 1)
  const [sender, targetId, content, options] = calls.sends[0]
  assert.equal(sender, PARENT)
  assert.equal(targetId, 'child-1')
  assert.deepEqual(content, [{ type: 'text', text: 'fix it again' }])
  assert.equal(options.signal, SIGNAL)
})

test('dspack_send_message refuses a conversation that belongs to another agent', async (t) => {
  const { manager, calls, setRows } = await setupDelegation(t)
  setRows([
    {
      kind: 'child',
      id: 'child-1',
      mode: 'continuable',
      label: 'alpha/reviewer',
      name: 'agent-1',
      activity: 'running',
      parentId: PARENT.id,
      depth: 1,
    },
  ])

  await assert.rejects(
    manager.sendMessage(
      { agent: 'alpha/fixer', subagentId: 'child-1', message: 'do it' },
      { agent: PARENT, signal: SIGNAL },
    ),
    /belongs to "alpha\/reviewer", not "alpha\/fixer"/,
  )
  assert.equal(calls.sends.length, 0)
  assert.equal(calls.starts.length, 0)
})

test('dspack_send_message refuses an unknown conversation id', async (t) => {
  const { manager, calls, setRows } = await setupDelegation(t)
  setRows([])

  await assert.rejects(
    manager.sendMessage(
      { agent: 'alpha/fixer', subagentId: 'missing-child', message: 'do it' },
      { agent: PARENT, signal: SIGNAL },
    ),
    /was not found under this session/,
  )
  assert.equal(calls.sends.length, 0)
})

test('dspack_list_conversations keeps only continuable conversations of loaded dspack agents', async (t) => {
  const { manager, setRows } = await setupDelegation(t)
  setRows([
    {
      kind: 'child',
      id: 'child-running',
      mode: 'continuable',
      label: 'alpha/fixer',
      name: 'agent-1',
      activity: 'running',
      parentId: PARENT.id,
      depth: 1,
    },
    {
      kind: 'child',
      id: 'child-inactive',
      mode: 'continuable',
      label: 'alpha/fixer',
      activity: 'inactive',
      parentId: PARENT.id,
      depth: 1,
    },
    {
      kind: 'child',
      id: 'child-foreign',
      mode: 'continuable',
      label: 'outside/agent',
      activity: 'inactive',
      parentId: PARENT.id,
      depth: 1,
    },
    {
      kind: 'child',
      id: 'child-one-shot',
      mode: 'one-shot',
      label: 'alpha/fixer',
      activity: 'inactive',
      parentId: PARENT.id,
      depth: 1,
    },
    { kind: 'diagnostic', id: 'broken', reason: 'unavailable', parentId: PARENT.id, depth: 1 },
  ])

  const all = await manager.listConversations({}, { agent: PARENT, signal: SIGNAL })
  assert.deepEqual(all.conversations, [
    { subagentId: 'child-running', agent: 'alpha/fixer', name: 'agent-1', activity: 'running' },
    { subagentId: 'child-inactive', agent: 'alpha/fixer', activity: 'inactive' },
  ])
  assert.equal(all.total, 2)

  const filtered = await manager.listConversations({ agent: 'alpha/reviewer' }, { agent: PARENT, signal: SIGNAL })
  assert.deepEqual(filtered, { conversations: [], total: 0 })
})

test('dspack_list_conversations honours its limit while reporting the total', async (t) => {
  const { manager, setRows } = await setupDelegation(t)
  setRows([
    { kind: 'child', id: 'one', mode: 'continuable', label: 'alpha/fixer', activity: 'inactive' },
    { kind: 'child', id: 'two', mode: 'continuable', label: 'alpha/fixer', activity: 'inactive' },
  ])

  const result = await manager.listConversations({ limit: 1 }, { agent: PARENT, signal: SIGNAL })
  assert.equal(result.conversations.length, 1)
  assert.equal(result.conversations[0].subagentId, 'one')
  assert.equal(result.total, 2)
})

test('the delegation tool surface grows send_message and list_conversations only while agents are loaded', async (t) => {
  const { manager, registry } = await setupDelegation(t)

  for (const name of ['dspack_delegate', 'dspack_send_message', 'dspack_list_conversations']) {
    assert.ok(registry.tools.has(name), `expected ${name} to be registered`)
  }
  assert.match(registry.tools.get('dspack_delegate').description, /NEW child session/)
  assert.match(registry.tools.get('dspack_delegate').description, /dspack_send_message/)

  await manager.setEnabled('alpha', false)
  for (const name of ['dspack_delegate', 'dspack_send_message', 'dspack_list_conversations']) {
    assert.equal(registry.tools.has(name), false, `expected ${name} to be removed with the last agent`)
  }

  await manager.setEnabled('alpha', true)
  for (const name of ['dspack_delegate', 'dspack_send_message', 'dspack_list_conversations']) {
    assert.ok(registry.tools.has(name), `expected ${name} to return with the agent`)
  }
})

test('a cold-resumed subagent-exposed dspack child gets its instructions and tool scope again', async (t) => {
  const sections = []
  const restrictions = []
  const guards = []
  // Subagent-exposed children record the parent's composed preset in their
  // header. That preset is not the child agent's own preset id, so the
  // loader must still inject its instructions on resume.
  const session = { header: { agentPreset: 'standard' } }
  const child = {
    id: 'child-1',
    session,
    ctx: {
      inject(names, callback) {
        assert.deepEqual(names, ['tools', 'systemPrompt'])
        callback({
          systemPrompt: {
            section(section) {
              sections.push(section)
            },
          },
          tools: {
            get(name) {
              return name === 'read' || name === 'write' || name === 'edit' ? { name } : undefined
            },
            restrict(restriction) {
              restrictions.push(restriction)
            },
            guard(guard) {
              guards.push(guard)
            },
          },
        })
        return { dispose() {} }
      },
    },
  }
  const projections = {
    getProjections(received, keys) {
      assert.equal(received, session)
      assert.deepEqual(keys, ['subagent'])
      return { values: { subagent: { mode: 'continuable', label: 'alpha/fixer', seq: 4 } } }
    },
  }
  const { registry } = await setupDelegation(t, { ctxOverrides: { sessionProjections: projections } })

  for (const handler of registry.events.get('agent/created')) {
    await handler({ agent: child, source: 'resume' })
  }

  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'dspack:alpha:fixer')
  assert.equal(sections[0].text, 'You fix things.')
  assert.deepEqual(restrictions, [{ allow: ['read', 'write', 'edit'] }])
  assert.equal(guards.length, 1)
  assert.equal(guards[0]({ name: 'dspack_delegate' }), 'dspack agent "alpha/fixer" may not delegate')
  assert.equal(guards[0]({ name: 'read' }), undefined)
})

test('a resumed preset-backed dspack child is left to DSH preset restoration', async (t) => {
  let injected = 0
  const session = { header: { agentPreset: 'alpha.reviewer' } }
  const child = {
    id: 'child-1',
    session,
    ctx: {
      inject() {
        injected += 1
        return { dispose() {} }
      },
    },
  }
  const projections = {
    getProjections(received, keys) {
      assert.equal(received, session)
      assert.deepEqual(keys, ['subagent'])
      return { values: { subagent: { mode: 'continuable', label: 'alpha/reviewer', seq: 4 } } }
    },
  }
  const { registry } = await setupDelegation(t, { ctxOverrides: { sessionProjections: projections } })

  for (const handler of registry.events.get('agent/created')) {
    await handler({ agent: child, source: 'resume' })
  }

  assert.equal(injected, 0)
})
