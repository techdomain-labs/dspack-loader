/**
 * The panel's host surface: one read route plus one action route over the live
 * loader state.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { ACTION_ROUTE, PANEL_ROUTE, panelPayload, serveAction, servePacks } from '../lib/web.js'

/** One pack summary shaped like the loader's `listPacks()` entry. */
const SAMPLE = {
  id: 'acme-review',
  name: 'Acme Review',
  path: 'E:/packs/acme-review',
  enabled: true,
  status: 'ok',
  capabilities: { skills: true },
  counts: { skills: 2, mcpServers: 1, agents: 0, commands: 0, hooks: 0 },
  diagnostics: [],
}

/**
 * A manager stand-in exposing just what the routes read.
 * @param overrides - per-test replacements for one operation.
 * @returns the stub.
 */
function managerStub(overrides = {}) {
  return {
    registryPath: 'C:/Users/x/.dsh/dspack/registry.json',
    listPacks: () => ({ total: 1, packs: [SAMPLE] }),
    packStatus: (id) => ({ pack: { ...SAMPLE, id } }),
    rescanPacks: async (id) => ({ packs: [{ ...SAMPLE, ...(id === undefined ? {} : { id }) }] }),
    setEnabled: async (id, enabled) => ({ status: 'ok', text: `${enabled ? 'enabled' : 'disabled'} ${id}` }),
    inspectPack: async (packPath) => ({
      id: 'acme-review',
      name: 'Acme Review',
      path: packPath,
      fingerprint: 'sha256:abc',
      preview: `Pack: Acme Review (acme-review)\nPath: ${packPath}`,
      diff: undefined,
      registered: false,
      defaults: ['skills', 'agents', 'mcp-http'],
      idConflict: null,
    }),
    registerPack: async (packPath, capabilities) => ({
      id: 'acme-review',
      status: 'ok',
      text: `registered acme-review at ${packPath} (${capabilities.join(', ')})`,
    }),
    forgetPack: async (id) => ({ id, removed: true, text: `removed ${id}` }),
    ...overrides,
  }
}

/** Capture one response into `{ status, headers, body }`. */
function responseStub() {
  const captured = { status: 0, headers: {}, body: undefined }
  return {
    captured,
    writeHead(status, headers) {
      captured.status = status
      captured.headers = headers ?? {}
    },
    end(body) {
      captured.body = body
    },
  }
}

/**
 * One request stand-in: the body is emitted on the next microtask so the body
 * reader can attach its listeners first.
 * @param options - `{ method, headers, body }`.
 * @returns the stub request.
 */
function requestStub({ method = 'POST', headers = {}, body = '{}' } = {}) {
  const handlers = new Map()
  const request = {
    method,
    headers,
    on(event, handler) {
      handlers.set(event, handler)
      return request
    },
  }
  queueMicrotask(() => {
    if (body !== undefined) handlers.get('data')?.(Buffer.from(body))
    handlers.get('end')?.()
  })
  return request
}

/** Parse one captured JSON body. */
function json(response) {
  return JSON.parse(response.captured.body)
}

test('both panel routes are exact paths', () => {
  assert.equal(PANEL_ROUTE, '/dspack/packs')
  assert.equal(ACTION_ROUTE, '/dspack/action')
})

test('the payload carries the total, the packs and the registry path', () => {
  const payload = panelPayload(managerStub())
  assert.equal(payload.total, 1)
  assert.equal(payload.packs[0].id, 'acme-review')
  assert.match(payload.registryPath, /registry\.json$/)
})

test('GET answers JSON, HEAD answers headers only', () => {
  for (const method of ['GET', 'HEAD']) {
    const response = responseStub()
    servePacks({ method }, response, managerStub())
    assert.equal(response.captured.status, 200)
    assert.match(response.captured.headers['content-type'], /^application\/json/)
    assert.equal(response.captured.headers['cache-control'], 'no-store')
    if (method === 'HEAD') assert.equal(response.captured.body, undefined)
    else assert.equal(json(response).packs[0].id, 'acme-review')
  }
})

test('the read route accepts no mutating method', () => {
  const response = responseStub()
  servePacks({ method: 'POST' }, response, managerStub())
  assert.equal(response.captured.status, 405)
  assert.equal(response.captured.headers.allow, 'GET, HEAD')
})

test('a payload that cannot be serialized answers 500 instead of hanging', () => {
  const cyclic = { id: 'x', status: 'ok' }
  cyclic.self = cyclic
  const response = responseStub()
  servePacks({ method: 'GET' }, response, {
    registryPath: 'x',
    listPacks: () => ({ total: 1, packs: [cyclic] }),
  })
  assert.equal(response.captured.status, 500)
})

test('the action route refuses a request the panel did not make', async () => {
  for (const headers of [{}, { 'content-type': 'application/json' }, { 'x-dspack-panel': '1' }]) {
    const response = responseStub()
    await serveAction(requestStub({ headers }), response, managerStub())
    assert.equal(response.captured.status, 415)
  }
  const wrongMethod = responseStub()
  await serveAction({ method: 'GET', headers: {} }, wrongMethod, managerStub())
  assert.equal(wrongMethod.captured.status, 405)
})

test('the action route rejects an unknown or incomplete request', async () => {
  const panelHeaders = { 'content-type': 'application/json', 'x-dspack-panel': '1' }
  const unknown = responseStub()
  await serveAction(requestStub({ headers: panelHeaders, body: '{"action":"restart"}' }), unknown, managerStub())
  assert.equal(unknown.captured.status, 400)
  assert.match(json(unknown).error, /unknown action/)

  const noPack = responseStub()
  await serveAction(requestStub({ headers: panelHeaders, body: '{"action":"status"}' }), noPack, managerStub())
  assert.equal(noPack.captured.status, 400)
  assert.match(json(noPack).error, /needs a packId/)

  const noPath = responseStub()
  await serveAction(requestStub({ headers: panelHeaders, body: '{"action":"inspect"}' }), noPath, managerStub())
  assert.equal(noPath.captured.status, 400)
  assert.match(json(noPath).error, /needs a path/)

  const blankPath = responseStub()
  await serveAction(requestStub({ headers: panelHeaders, body: '{"action":"add","path":"   "}' }), blankPath, managerStub())
  assert.equal(blankPath.captured.status, 400)
  assert.match(json(blankPath).error, /needs a path/)

  const notJson = responseStub()
  await serveAction(requestStub({ headers: panelHeaders, body: 'not json' }), notJson, managerStub())
  assert.equal(notJson.captured.status, 400)
  assert.match(json(notJson).error, /not JSON/)
})

test('status, rescan, enable and disable answer with rendered text and fresh state', async () => {
  const headers = { 'content-type': 'application/json', 'x-dspack-panel': '1' }
  const cases = [
    ['status', '{"action":"status","packId":"acme-review"}', /acme-review/],
    ['rescan', '{"action":"rescan"}', /re-scanned/],
    ['enable', '{"action":"enable","packId":"acme-review"}', /enabled acme-review/],
    ['disable', '{"action":"disable","packId":"acme-review"}', /disabled acme-review/],
  ]
  for (const [action, body, expected] of cases) {
    const response = responseStub()
    await serveAction(requestStub({ headers, body }), response, managerStub())
    const payload = json(response)
    assert.equal(response.captured.status, 200)
    assert.equal(payload.ok, true, action)
    assert.equal(payload.action, action)
    assert.match(payload.text, expected)
    // Every action returns the list again so the panel needs no second read.
    assert.equal(payload.packs[0].id, 'acme-review')
  }
})

test('a failing action reports the loader message instead of a status code', async () => {
  const response = responseStub()
  await serveAction(
    requestStub({ headers: { 'content-type': 'application/json', 'x-dspack-panel': '1' }, body: '{"action":"enable","packId":"ghost"}' }),
    response,
    managerStub({
      setEnabled: async () => {
        throw new Error('no dspack pack with id "ghost"')
      },
    }),
  )
  const payload = json(response)
  assert.equal(response.captured.status, 200)
  assert.equal(payload.ok, false)
  assert.match(payload.text, /no dspack pack with id "ghost"/)
})

test('inspect returns the preview and the grant defaults without registering', async () => {
  const response = responseStub()
  await serveAction(
    requestStub({
      headers: { 'content-type': 'application/json', 'x-dspack-panel': '1' },
      body: '{"action":"inspect","path":"E:/packs/new-pack"}',
    }),
    response,
    managerStub(),
  )
  const payload = json(response)
  assert.equal(response.captured.status, 200)
  assert.equal(payload.ok, true)
  assert.equal(payload.inspection.path, 'E:/packs/new-pack')
  assert.deepEqual(payload.inspection.defaults, ['skills', 'agents', 'mcp-http'])
  assert.match(payload.text, /Pack: Acme Review/)
  // Read-only: the list still comes back untouched.
  assert.equal(payload.total, 1)
})

test('add forwards the granted capabilities and reports the registration', async () => {
  const seen = []
  const response = responseStub()
  await serveAction(
    requestStub({
      headers: { 'content-type': 'application/json', 'x-dspack-panel': '1' },
      body: '{"action":"add","path":"E:/packs/new-pack","capabilities":["skills","hooks",42]}',
    }),
    response,
    managerStub({
      registerPack: async (packPath, capabilities) => {
        seen.push({ packPath, capabilities })
        return { id: 'new-pack', status: 'ok', text: 'registered new-pack' }
      },
    }),
  )
  const payload = json(response)
  assert.equal(payload.ok, true)
  assert.equal(payload.action, 'add')
  assert.match(payload.text, /registered new-pack/)
  assert.deepEqual(seen, [{ packPath: 'E:/packs/new-pack', capabilities: ['skills', 'hooks'] }])
})

test('remove deletes through the loader and returns the fresh list', async () => {
  const seen = []
  const response = responseStub()
  await serveAction(
    requestStub({
      headers: { 'content-type': 'application/json', 'x-dspack-panel': '1' },
      body: '{"action":"remove","packId":"acme-review"}',
    }),
    response,
    managerStub({
      forgetPack: async (id) => {
        seen.push(id)
        return { id, removed: true, text: `removed ${id}` }
      },
      listPacks: () => ({ total: 0, packs: [] }),
    }),
  )
  const payload = json(response)
  assert.equal(payload.ok, true)
  assert.match(payload.text, /removed acme-review/)
  assert.deepEqual(seen, ['acme-review'])
  assert.equal(payload.total, 0)
})
