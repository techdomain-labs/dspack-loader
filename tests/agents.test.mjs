/**
 * Agent discovery, frontmatter validation and session-preset composition.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import {
  ABSTRACT_TOOLS,
  DEFAULT_AGENT_TOOLS,
  TOOL_NAMES,
  buildSessionPreset,
  discoverAgents,
  readAgentFile,
  resolveModelSpec,
  resolveToolSpec,
  selectedToolNames,
} from '../lib/agents.js'
import { agentMarkdown, makePack, writeFiles } from './helpers.mjs'

test('readAgentFile parses a subagent declaration', async (t) => {
  const root = await makePack(t, { name: 'agents' })
  await writeFiles(root, {
    'com.deepseek.dsh/agents/fixer.agent.md': agentMarkdown('fixer', {
      tools: ['fs', 'fs_search', 'shell', 'todo'],
      body: 'You fix things.',
    }),
  })
  const read = await readAgentFile(path.join(root, 'com.deepseek.dsh/agents/fixer.agent.md'), 'fixer')
  assert.equal(read.error, undefined)
  assert.equal(read.agent.expose, 'subagent')
  assert.deepEqual([...read.agent.tools], ['fs', 'fs_search', 'shell', 'todo'])
  assert.equal(read.agent.toolsListed, true)
  assert.equal(read.agent.instructions, 'You fix things.')
})

test('readAgentFile rejects bad expose, name and unknown tools', async (t) => {
  const root = await makePack(t, { name: 'agents' })
  await writeFiles(root, {
    'com.deepseek.dsh/agents/bad-expose.agent.md': agentMarkdown('bad-expose', { expose: 'root' }),
    'com.deepseek.dsh/agents/Bad_Name.agent.md': agentMarkdown('bad_name'),
    'com.deepseek.dsh/agents/unknown.agent.md': agentMarkdown('unknown', { tools: ['fs', 'teleport'] }),
  })
  const base = path.join(root, 'com.deepseek.dsh/agents')
  assert.match((await readAgentFile(path.join(base, 'bad-expose.agent.md'), 'bad-expose')).error, /"expose" must be/)
  assert.match((await readAgentFile(path.join(base, 'Bad_Name.agent.md'), 'Bad_Name')).error, /kebab-case/)
  assert.match((await readAgentFile(path.join(base, 'unknown.agent.md'), 'unknown')).error, /unknown abstract tool "teleport"/)
})

test('resolveToolSpec defaults exclude mcp, and an explicit list is honored', () => {
  const fallback = resolveToolSpec(undefined)
  assert.equal(fallback.listed, false)
  assert.deepEqual([...fallback.selection], DEFAULT_AGENT_TOOLS)
  assert.equal(fallback.selection.has('mcp'), false)

  const explicit = resolveToolSpec(['fs', 'mcp'])
  assert.equal(explicit.listed, true)
  assert.deepEqual([...explicit.selection], ['fs', 'mcp'])
  assert.deepEqual([...selectedToolNames({ tools: explicit.selection })], ['read', 'write', 'edit'])
})

test('resolveModelSpec maps provider, model and reasoning effort', () => {
  assert.equal(resolveModelSpec(undefined).value, undefined)
  assert.deepEqual(resolveModelSpec({ provider: 'deepseek', model: 'chat', 'reasoning-effort': 'high' }).value, {
    provider: 'deepseek',
    model: 'chat',
    reasoningEffort: 'high',
  })
})

test('buildSessionPreset composes a gated preset for a declared tool list', async (t) => {
  const root = await makePack(t, { name: 'agents' })
  await writeFiles(root, {
    'com.deepseek.dsh/agents/reviewer.agent.md': agentMarkdown('reviewer', {
      expose: 'session',
      tools: ['fs', 'shell', 'ask_user', 'skill', 'mcp'],
      body: 'You review.',
    }),
  })
  const read = await readAgentFile(path.join(root, 'com.deepseek.dsh/agents/reviewer.agent.md'), 'reviewer')
  const preset = buildSessionPreset(read.agent, {
    packId: 'acme',
    mcpTools: ['mcp__acme__echo__echo'],
  })

  assert.equal(preset.id, 'acme.reviewer')
  assert.equal(preset.name, 'reviewer')
  assert.equal(preset.plugins[0].id, 'persona')
  assert.equal(preset.plugins[0].config.prefix, 'You review.')
  const gate = preset.plugins.find((row) => row.id === 'dspack-gate')
  assert.ok(gate, 'expected a dspack-gate row')
  assert.ok(gate.config.gate.allow.includes('read'))
  assert.ok(gate.config.gate.allow.includes('mcp__acme__echo__echo'))
  assert.ok(!gate.config.gate.allow.includes('subagent'))
  const shellRows = preset.plugins.filter((row) => row.id === 'tool-bash' || row.id === 'tool-pwsh')
  assert.equal(shellRows.length, 2)
  assert.equal(shellRows.find((row) => row.id === 'tool-bash').disabled, process.platform === 'win32')
  assert.equal(shellRows.find((row) => row.id === 'tool-pwsh').disabled, process.platform !== 'win32')
})

test('buildSessionPreset omits the gate when tools are not declared', async (t) => {
  const root = await makePack(t, { name: 'agents' })
  await writeFiles(root, {
    'com.deepseek.dsh/agents/plain.agent.md': agentMarkdown('plain', { expose: 'session' }),
  })
  const read = await readAgentFile(path.join(root, 'com.deepseek.dsh/agents/plain.agent.md'), 'plain')
  const preset = buildSessionPreset(read.agent, { packId: 'acme' })
  assert.equal(preset.plugins.some((row) => row.id === 'dspack-gate'), false)
})

test('discoverAgents sorts and reports duplicates and bad files', async (t) => {
  const root = await makePack(t, { name: 'agents' })
  await writeFiles(root, {
    'com.deepseek.dsh/agents/b.agent.md': agentMarkdown('b'),
    'com.deepseek.dsh/agents/a.agent.md': agentMarkdown('a'),
    'com.deepseek.dsh/agents/broken.agent.md': '---\nname: broken\n---\n',
  })
  const discovered = await discoverAgents([path.join(root, 'com.deepseek.dsh/agents')], 'agents')
  assert.deepEqual(discovered.agents.map((agent) => agent.name), ['a', 'b'])
  assert.ok(discovered.diagnostics.some((entry) => /must declare "description"/.test(entry.message)))
  assert.ok(ABSTRACT_TOOLS.includes('mcp'))
  assert.deepEqual(TOOL_NAMES.fs, ['read', 'write', 'edit'])
})
