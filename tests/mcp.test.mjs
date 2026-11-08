/**
 * `mcp.json` parsing: transports, trust keys and server-name namespacing.
 */

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { parseMcpConfig, uniqueServerName } from '../lib/mcp.js'
import { makePack, writeFiles } from './helpers.mjs'

async function mcpPack(t, mcpServers) {
  const root = await makePack(t, { name: 'mcp' })
  await writeFiles(root, { 'mcp.json': { mcpServers } })
  return { root, file: path.join(root, 'mcp.json') }
}

test('parseMcpConfig maps stdio and streamable-http to separate trust keys', async (t) => {
  const { root, file } = await mcpPack(t, {
    echo: { command: 'node', args: ['echo.mjs'], env: { A: 'b' } },
    remote: { type: 'streamable-http', url: 'http://127.0.0.1:9/mcp', headers: { X: 'y' } },
  })
  const parsed = await parseMcpConfig(file, root, 'pack')
  assert.equal(parsed.servers.length, 2)
  const byName = new Map(parsed.servers.map((server) => [server.name, server]))
  assert.equal(byName.get('echo').trust, 'mcp-stdio')
  assert.equal(byName.get('echo').serverName, 'pack__echo')
  assert.equal(byName.get('echo').transport, 'stdio')
  assert.deepEqual(byName.get('echo').command, ['node', 'echo.mjs'])
  assert.equal(byName.get('remote').trust, 'mcp-http')
  assert.equal(byName.get('remote').transport, 'streamable-http')
  assert.deepEqual(parsed.diagnostics, [])
})

test('parseMcpConfig skips SSE with a transport diagnostic', async (t) => {
  const { root, file } = await mcpPack(t, { old: { type: 'sse', url: 'http://127.0.0.1:9/sse' } })
  const parsed = await parseMcpConfig(file, root, 'pack')
  assert.equal(parsed.servers.length, 0)
  assert.ok(parsed.diagnostics.some((entry) => entry.code === 'mcp.transport-unsupported'))
})

test('parseMcpConfig rejects an undeclared transport and a cwd escape', async (t) => {
  const { root, file } = await mcpPack(t, {
    neither: { args: [] },
    escaping: { command: 'node', cwd: '../outside' },
  })
  const parsed = await parseMcpConfig(file, root, 'pack')
  assert.equal(parsed.servers.length, 0)
  assert.ok(parsed.diagnostics.some((entry) => /must declare "command"/.test(entry.message)))
  assert.ok(parsed.diagnostics.some((entry) => /cwd escapes the pack root/.test(entry.message)))
})

test('parseMcpConfig returns nothing for a missing or empty file', async (t) => {
  const root = await makePack(t, { name: 'mcp' })
  assert.deepEqual(await parseMcpConfig(path.join(root, 'mcp.json'), root, 'pack'), { servers: [], diagnostics: [] })
  await writeFiles(root, { 'mcp.json': { mcpServers: {} } })
  assert.deepEqual((await parseMcpConfig(path.join(root, 'mcp.json'), root, 'pack')).servers, [])
})

test('uniqueServerName truncates to the 32-character server-name budget', () => {
  const used = new Set()
  const name = uniqueServerName('a-very-long-pack-id-that-does-not-fit', 'a-very-long-server-name-that-does-not-fit', used)
  assert.ok(name.length <= 32)
  assert.match(name, /^[A-Za-z0-9_-]+$/)
  const duplicate = uniqueServerName('a-very-long-pack-id-that-does-not-fit', 'a-very-long-server-name-that-does-not-fit', used)
  assert.notEqual(duplicate, name)
  assert.ok(duplicate.length <= 32)
})
