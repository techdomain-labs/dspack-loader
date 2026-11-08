/**
 * Re-registration surface diff.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { collectSurface, diffSurfaces, formatCapabilityChange, formatSurfaceDiff } from '../lib/diff.js'
import { parsePack } from '../lib/manifest.js'
import { agentMarkdown, commandMarkdown, makePack, skillMarkdown } from './helpers.mjs'

async function surfaceFor(t, files, name = 'diff') {
  const root = await makePack(t, { name, files })
  return collectSurface(await parsePack(root))
}

test('collectSurface lists every declared capability', async (t) => {
  const surface = await surfaceFor(t, {
    'skills/one/SKILL.md': skillMarkdown('one'),
    'mcp.json': {
      mcpServers: {
        echo: { command: 'node', args: ['echo.mjs'] },
        remote: { type: 'streamable-http', url: 'http://127.0.0.1:1/mcp' },
      },
    },
    'com.deepseek.dsh/agents/fixer.agent.md': agentMarkdown('fixer'),
    'com.deepseek.dsh/commands/review.md': commandMarkdown('review'),
    'com.deepseek.dsh/hooks/hooks.json': { version: 1, hooks: { 'tools/pre-execute': [{ command: 'node hook.mjs' }] } },
  })
  assert.deepEqual(surface.skills, ['one'])
  assert.deepEqual(surface.mcpServers, ['echo [stdio]', 'remote [streamable-http]'])
  assert.deepEqual(surface.agents, ['fixer (subagent)'])
  assert.deepEqual(surface.commands, ['/review'])
  assert.deepEqual(surface.hooks, ['tools/pre-execute: node hook.mjs'])
  assert.match(surface.fingerprint, /^sha256:/)
})

test('diffSurfaces reports additions, removals and fingerprint change', async (t) => {
  const before = await surfaceFor(t, {
    'skills/old/SKILL.md': skillMarkdown('old'),
    'com.deepseek.dsh/commands/old.md': commandMarkdown('old'),
  }, 'before')
  const after = await surfaceFor(t, {
    'skills/new/SKILL.md': skillMarkdown('new'),
    'com.deepseek.dsh/commands/new.md': commandMarkdown('new'),
  }, 'after')
  const diff = diffSurfaces(before, after)
  assert.equal(diff.changed, true)
  assert.equal(diff.fingerprint.changed, true)
  assert.deepEqual(diff.added.skills, ['new'])
  assert.deepEqual(diff.removed.skills, ['old'])
  assert.deepEqual(diff.added.commands, ['/new'])
  assert.deepEqual(diff.removed.commands, ['/old'])
})

test('an unchanged pack renders an explicit "no changes" diff', async (t) => {
  const surface = await surfaceFor(t, {
    'skills/one/SKILL.md': skillMarkdown('one'),
  })
  const diff = diffSurfaces(surface, surface)
  assert.equal(diff.changed, false)
  assert.equal(formatSurfaceDiff(diff), 'Changes since the previous registration: no changes (same capabilities and fingerprint).')
})

test('formatSurfaceDiff prints fingerprint and per-capability changes', async (t) => {
  const before = await surfaceFor(t, {
    'skills/old/SKILL.md': skillMarkdown('old'),
  }, 'before')
  const after = await surfaceFor(t, {
    'skills/new/SKILL.md': skillMarkdown('new'),
  }, 'after')
  const text = formatSurfaceDiff(diffSurfaces(before, after))
  assert.match(text, /Changes since the previous registration:/)
  assert.match(text, /fingerprint: sha256:.+ -> sha256:.+/)
  assert.match(text, /\+ skills: new/)
  assert.match(text, /- skills: old/)
})

test('an unreadable previous surface is called out', () => {
  const text = formatSurfaceDiff({ readable: false, changed: true })
  assert.match(text, /previous pack state could not be read/)
})

test('formatCapabilityChange returns undefined when grants are unchanged', () => {
  assert.equal(formatCapabilityChange({ skills: true }, { skills: true }), undefined)
  assert.equal(
    formatCapabilityChange({ skills: true, hooks: false }, { skills: true, hooks: true }),
    '  grants changed: +hooks',
  )
  assert.equal(
    formatCapabilityChange({ skills: true, commands: true }, { skills: true }),
    '  grants changed: -commands',
  )
})
