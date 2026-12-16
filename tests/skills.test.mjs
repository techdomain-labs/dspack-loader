/**
 * Skill discovery, within-pack duplicates and cross-pack conflict resolution.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import {
  discoverSkills,
  readSkill,
  registerSkillProvider,
  resolveSkillConflicts,
} from '../lib/skills.js'
import { agentMarkdown, createFakeCtx, makePack, skillMarkdown, writeFiles } from './helpers.mjs'

test('discoverSkills finds directory and flat forms, sorted', async (t) => {
  const root = await makePack(t, {
    name: 'skills',
    files: {
      'skills/b/SKILL.md': skillMarkdown('b'),
      'skills/a.md': skillMarkdown('a'),
      'skills/not-a-skill/readme.txt': 'ignored',
    },
  })
  const discovered = await discoverSkills([path.join(root, 'skills')])
  assert.deepEqual(discovered.skills.map((skill) => skill.name), ['a', 'b'])
  assert.equal(discovered.skills[1].invocation.modelInvocable, true)
})

test('skills must be kebab-case with name and description', async (t) => {
  const root = await makePack(t, {
    name: 'skills',
    files: {
      'skills/String_Name.md': skillMarkdown('string-name'),
      'skills/missing-description.md': '---\nname: missing-description\n---\n',
    },
  })
  const discovered = await discoverSkills([path.join(root, 'skills')])
  assert.deepEqual(discovered.skills, [])
  assert.ok(discovered.diagnostics.some((entry) => /must be kebab-case/.test(entry.message)))
  assert.ok(discovered.diagnostics.some((entry) => /must declare "description"/.test(entry.message)))
})

test('a duplicate skill name inside one pack keeps the first and reports it', async (t) => {
  const root = await makePack(t, {
    name: 'skills',
    files: {
      'skills/a.md': skillMarkdown('same'),
      'skills/same/SKILL.md': skillMarkdown('same'),
    },
  })
  const discovered = await discoverSkills([path.join(root, 'skills')])
  assert.equal(discovered.skills.length, 1)
  assert.ok(discovered.diagnostics.some((entry) => /duplicate skill "same"/.test(entry.message)))
})

test('readSkill exposes invocation flags and ignores whenToUse', async (t) => {
  const root = await makePack(t, { name: 'skills' })
  await writeFiles(root, {
    'skills/read/SKILL.md': '---\nname: read\ndescription: Read a file\nwhenToUse: when asked.\ndisable-model-invocation: true\nuser-invocable: false\n---\n\nBody.\n',
  })
  const read = await readSkill(path.join(root, 'skills/read/SKILL.md'), 'read', path.join(root, 'skills/read'))
  assert.deepEqual(read.skill.invocation, { modelInvocable: false, userInvocable: false })
  assert.equal('whenToUse' in read.skill, false)
})

test('listed skill candidates omit whenToUse', async (t) => {
  const root = await makePack(t, { name: 'skills' })
  await writeFiles(root, {
    'skills/triage/SKILL.md': '---\nname: triage\ndescription: Triage a failure\nwhenToUse: when a check fails.\n---\n\nBody.\n',
  })
  const { ctx, registry } = createFakeCtx()
  const dispose = registerSkillProvider(ctx, {
    roots: [path.join(root, 'skills')],
    packId: 'acme',
    excluded: new Set(),
  })
  const provider = registry.skills.get('dspack:acme')
  const listed = await provider.list()
  assert.deepEqual(listed.candidates.map((candidate) => candidate.name), ['triage'])
  assert.equal('whenToUse' in listed.candidates[0], false)
  dispose()
})

test('listed skill candidates omit metadata', async (t) => {
  const root = await makePack(t, { name: 'skills' })
  await writeFiles(root, {
    'skills/triage/SKILL.md': '---\nname: triage\ndescription: Triage a failure\nmetadata:\n  owner: acme\n---\n\nBody.\n',
  })
  const { ctx, registry } = createFakeCtx()
  const dispose = registerSkillProvider(ctx, {
    roots: [path.join(root, 'skills')],
    packId: 'acme',
    excluded: new Set(),
  })
  const provider = registry.skills.get('dspack:acme')
  const listed = await provider.list()
  assert.deepEqual(listed.candidates.map((candidate) => candidate.name), ['triage'])
  assert.equal('metadata' in listed.candidates[0], false)
  dispose()
})

test('resolveSkillConflicts excludes names owned by an earlier pack', () => {
  const owners = new Map([
    ['shared', { packId: 'alpha', path: 'E:/alpha' }],
    ['mine', { packId: 'beta', path: 'E:/beta' }],
  ])
  const result = resolveSkillConflicts('beta', ['shared', 'mine', 'free'], owners)
  assert.deepEqual([...result.excluded], ['shared'])
  assert.deepEqual(result.conflicts, [{ name: 'shared', owner: 'alpha', ownerPath: 'E:/alpha' }])
})

test('a provider does not list or resolve shadowed skills', async (t) => {
  const root = await makePack(t, {
    name: 'skills',
    files: {
      'skills/shared/SKILL.md': skillMarkdown('shared'),
      'skills/own/SKILL.md': skillMarkdown('own'),
    },
  })
  const { ctx, registry } = createFakeCtx()
  const dispose = registerSkillProvider(ctx, {
    roots: [path.join(root, 'skills')],
    packId: 'beta',
    excluded: new Set(['shared']),
  })
  const provider = registry.skills.get('dspack:beta')
  const listed = await provider.list()
  assert.deepEqual(listed.candidates.map((candidate) => candidate.name), ['own'])
  assert.equal(listed.complete, true)
  assert.equal(await provider.get({ name: 'shared', locator: path.join(root, 'skills/shared/SKILL.md') }), undefined)
  dispose()
  assert.equal(registry.skills.has('dspack:beta'), false)
})

test('a flat .md file with a non-kebab base name is rejected', async (t) => {
  const root = await makePack(t, {
    name: 'skills',
    files: {
      'skills/fixer.agent.md': agentMarkdown('fixer'),
    },
  })
  const discovered = await discoverSkills([path.join(root, 'skills')])
  assert.deepEqual(discovered.skills, [])
  assert.ok(discovered.diagnostics.some((entry) => /must be kebab-case/.test(entry.message)))
})
