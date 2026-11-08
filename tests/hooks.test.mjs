/**
 * Hook configuration validation and decision mapping.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import {
  HOOK_EVENTS,
  HookRuntime,
  aggregatePost,
  aggregatePre,
  parseHooksConfig,
} from '../lib/hooks.js'
import { makePack, writeFiles } from './helpers.mjs'

async function hooksPack(t, hooks) {
  const root = await makePack(t, { name: 'hooks' })
  await writeFiles(root, {
    'com.deepseek.dsh/hooks/hooks.json': { version: 1, hooks },
  })
  return { root, file: path.join(root, 'com.deepseek.dsh/hooks/hooks.json') }
}

test('parseHooksConfig accepts every documented event', async (t) => {
  const hooks = {}
  for (const event of Object.keys(HOOK_EVENTS)) {
    hooks[event] = [{ command: 'node hook.mjs' }]
  }
  const { root, file } = await hooksPack(t, hooks)
  const parsed = await parseHooksConfig(file, root)
  assert.equal(parsed.hooks.size, Object.keys(HOOK_EVENTS).length)
  assert.deepEqual(parsed.diagnostics, [])
  assert.equal(parsed.hooks.get('tools/pre-execute')[0].mode, 'waterfall')
  assert.equal(parsed.hooks.get('tools/pre-execute')[0].decision, 'pre')
})

test('parseHooksConfig reports unsupported events as warnings and keeps the rest', async (t) => {
  const { root, file } = await hooksPack(t, {
    'tools/unknown': [{ command: 'node hook.mjs' }],
    'tools/pre-execute': [{ command: 'node hook.mjs' }],
  })
  const parsed = await parseHooksConfig(file, root)
  assert.equal(parsed.hooks.size, 1)
  assert.ok(parsed.diagnostics.some((entry) => entry.severity === 'warning' && /unsupported event/.test(entry.message)))
})

test('parseHooksConfig validates command, matcher, timeout, cwd and onError', async (t) => {
  const huge = await hooksPack(t, {
    'tools/pre-execute': [
      { command: '' },
      { command: 'node hook.mjs', matcher: '[' },
      { command: 'node hook.mjs', timeoutSec: 99 },
      { command: 'node hook.mjs', cwd: '../outside' },
      { command: 'node hook.mjs', onError: 'explode' },
      { command: 'node hook.mjs', env: { A: 1 } },
    ],
  })
  const parsed = await parseHooksConfig(huge.file, huge.root)
  assert.equal(parsed.hooks.size, 0)
  const messages = parsed.diagnostics.map((entry) => entry.message).join('\n')
  for (const expected of ['"command" is required', 'invalid matcher', 'timeoutSec', 'cwd escapes', 'onError', 'env']) {
    assert.match(messages, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
})

test('parseHooksConfig rejects a wrong version and a non-object', async (t) => {
  const root = await makePack(t, { name: 'hooks' })
  await writeFiles(root, {
    'com.deepseek.dsh/hooks/hooks.json': { version: 2, hooks: {} },
  })
  const file = path.join(root, 'com.deepseek.dsh/hooks/hooks.json')
  const parsed = await parseHooksConfig(file, root)
  assert.ok(parsed.diagnostics.some((entry) => /unsupported hooks version 2/.test(entry.message)))

  await writeFiles(root, { 'com.deepseek.dsh/hooks/hooks.json': [] })
  const notObject = await parseHooksConfig(file, root)
  assert.ok(notObject.diagnostics.some((entry) => /must be a JSON object/.test(entry.message)))
})

test('aggregatePre prefers deny, then the first ask', () => {
  assert.equal(aggregatePre([]), undefined)
  assert.deepEqual(aggregatePre([{ kind: 'ask', reason: 'a' }, { kind: 'deny', reason: 'b' }]), { kind: 'deny', reason: 'b' })
  assert.deepEqual(aggregatePre([{ kind: 'ask', reason: 'a' }, { kind: 'ask', reason: 'b' }]), { kind: 'ask', reason: 'a' })
})

test('aggregatePost returns the first block', () => {
  assert.equal(aggregatePost([]), undefined)
  assert.equal(aggregatePost([{ kind: 'accept' }]), undefined)
  assert.equal(aggregatePost([{ kind: 'block', feedback: 'a' }, { kind: 'block', feedback: 'b' }]).feedback, 'a')
})

test('mapPre maps deny, ask, and onError', () => {
  const runtime = new HookRuntime({})
  assert.deepEqual(runtime.mapPre({ ok: true, json: { decision: 'deny', reason: 'no' } }, {}), { kind: 'deny', reason: 'no' })
  assert.deepEqual(runtime.mapPre({ ok: true, json: { decision: 'ask', reason: 'check' } }, {}), { kind: 'ask', reason: 'check' })
  assert.deepEqual(
    runtime.mapPre({ ok: false, reason: 'timed out after 1s' }, { onError: 'deny' }),
    { kind: 'deny', reason: 'dspack hook failed: timed out after 1s' },
  )
  assert.equal(runtime.mapPre({ ok: false, reason: 'timed out after 1s' }, { onError: 'allow' }), undefined)
  assert.equal(runtime.mapPre({ ok: true, json: { decision: 'allow' } }, {}), undefined)
})

test('mapPost maps block and onError', () => {
  const runtime = new HookRuntime({})
  assert.deepEqual(
    runtime.mapPost({ ok: true, json: { decision: 'block', feedback: 'try again' } }, {}),
    { kind: 'block', feedback: [{ type: 'text', text: 'try again' }] },
  )
  assert.deepEqual(
    runtime.mapPost({ ok: false, reason: 'bad json' }, { onError: 'block' }),
    { kind: 'block', feedback: [{ type: 'text', text: 'dspack hook failed: bad json' }] },
  )
  assert.equal(runtime.mapPost({ ok: false, reason: 'bad json' }, { onError: 'accept' }), undefined)
  assert.equal(runtime.mapPost({ ok: true, json: { decision: 'accept' } }, {}), undefined)
})
