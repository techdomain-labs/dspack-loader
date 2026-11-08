/**
 * Web GUI data source for the dspack panel: one read route and one action route.
 *
 * The browser half cannot call model tools, so the panel reads the loader's live
 * state here and runs the same operations a human could type as `/dspack`
 * commands: `status`, `rescan`, `enable`, `disable`, `add` and `remove`.
 *
 * The two trust-changing actions are the panel's own dialog decisions, which is
 * why `add` is split in two steps: `inspect` parses a directory and returns the
 * preview plus the grants the dialog should start from, and only then does the
 * human confirm `add`. `remove` is a confirmed dialog as well. Both record
 * `grantedBy: 'web-panel'` so the registry distinguishes a panel decision from
 * a `/dspack add` one.
 *
 * Both routes answer only on the listener the Web GUI is bound to. The action
 * route additionally requires a JSON content type plus the panel header, so a
 * cross-origin page cannot reach it without a preflight this server never
 * answers.
 *
 * @module @techdomain-ai/dspack-loader/lib/web
 */

import { renderRescan, renderStatus } from './tools.js'

/** Exact path the panel reads. */
export const PANEL_ROUTE = '/dspack/packs'

/** Exact path the panel posts one action to. */
export const ACTION_ROUTE = '/dspack/action'

/** Largest action body accepted, in bytes. */
const MAX_BODY_BYTES = 4096

/**
 * Actions the panel may run.
 *
 * `rescan` may omit `packId` (all packs); `inspect` and `add` take a `path`;
 * `status`, `enable`, `disable` and `remove` take a `packId`.
 */
const ACTIONS = new Set(['status', 'rescan', 'enable', 'disable', 'inspect', 'add', 'remove'])

/** Actions that need a `path` instead of a `packId`. */
const PATH_ACTIONS = new Set(['inspect', 'add'])

/**
 * Build the panel payload from the live loader state.
 * @param manager - the dspack manager owning this registry.
 * @returns `total`, the pack summaries, and the registry path.
 */
export function panelPayload(manager) {
  const { packs, total } = manager.listPacks()
  return { total, registryPath: manager.registryPath, packs }
}

/**
 * Write one JSON response.
 * @param res - node response.
 * @param status - HTTP status code.
 * @param payload - JSON-serializable body.
 */
function writeJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

/**
 * Answer one `/dspack/packs` request with the live payload.
 * @param req - node request.
 * @param res - node response.
 * @param manager - the dspack manager owning this registry.
 */
export function servePacks(req, res, manager) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' })
    res.end()
    return
  }
  let body
  try {
    body = JSON.stringify(panelPayload(manager))
  } catch {
    // A payload the JSON encoder rejects must not hang the panel.
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('dspack: payload could not be serialized')
    return
  }
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(req.method === 'HEAD' ? undefined : body)
}

/**
 * Whether one request may read or mutate loader state.
 * @param req - node request.
 * @returns true for the panel's own JSON requests.
 */
function isPanelRequest(req) {
  const type = String(req.headers?.['content-type'] ?? '').toLowerCase()
  if (!type.startsWith('application/json')) return false
  return String(req.headers?.['x-dspack-panel'] ?? '') === '1'
}

/**
 * Read and parse one small JSON body.
 * @param req - node request.
 * @returns the parsed value, or `{}` for an empty body.
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let overflow = false
    req.on('data', (chunk) => {
      if (overflow) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        overflow = true
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (overflow) {
        reject(new Error('request body is too large'))
        return
      }
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text === '') {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new Error('request body is not JSON'))
      }
    })
    req.on('error', (error) => reject(error))
  })
}

/**
 * Run one panel action and answer with its rendered result plus fresh state.
 * @param req - node request.
 * @param res - node response.
 * @param manager - the dspack manager owning this registry.
 */
export async function serveAction(req, res, manager) {
  if (req.method !== 'POST') {
    res.writeHead(405, { allow: 'POST' })
    res.end()
    return
  }
  if (!isPanelRequest(req)) {
    writeJson(res, 415, { ok: false, error: 'expected a JSON panel request' })
    return
  }
  let body
  try {
    body = await readJsonBody(req)
  } catch (error) {
    writeJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) })
    return
  }
  const action = typeof body?.action === 'string' ? body.action : ''
  const packId = typeof body?.packId === 'string' && body.packId !== '' ? body.packId : undefined
  const packPath = typeof body?.path === 'string' && body.path.trim() !== '' ? body.path.trim() : undefined
  const capabilities = Array.isArray(body?.capabilities)
    ? body.capabilities.filter((entry) => typeof entry === 'string')
    : undefined
  if (!ACTIONS.has(action)) {
    writeJson(res, 400, { ok: false, error: `unknown action "${action}"` })
    return
  }
  if (PATH_ACTIONS.has(action) && packPath === undefined) {
    writeJson(res, 400, { ok: false, error: `action "${action}" needs a path` })
    return
  }
  if (action !== 'rescan' && !PATH_ACTIONS.has(action) && packId === undefined) {
    writeJson(res, 400, { ok: false, error: `action "${action}" needs a packId` })
    return
  }
  let text
  let ok = true
  let inspection
  try {
    if (action === 'status') text = renderStatus(manager.packStatus(packId))
    else if (action === 'rescan') text = renderRescan(await manager.rescanPacks(packId))
    else if (action === 'inspect') {
      inspection = await manager.inspectPack(packPath)
      text = inspection.preview
    } else if (action === 'add') text = (await manager.registerPack(packPath, capabilities)).text
    else if (action === 'remove') text = (await manager.forgetPack(packId)).text
    else text = (await manager.setEnabled(packId, action === 'enable')).text
  } catch (error) {
    ok = false
    text = error instanceof Error ? error.message : String(error)
  }
  writeJson(res, 200, {
    ok,
    action,
    ...(packId === undefined ? {} : { packId }),
    ...(packPath === undefined ? {} : { path: packPath }),
    text,
    ...(inspection === undefined ? {} : { inspection }),
    ...panelPayload(manager),
  })
}

/**
 * Register both panel routes when this composition has a Web server.
 *
 * The dependency is optional: a headless or CLI composition keeps the loader's
 * model and command surface untouched and simply serves no panel.
 *
 * @param ctx - the loader's host plugin context.
 * @param manager - the dspack manager owning this registry.
 */
export function registerPanelRoute(ctx, manager) {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(
      () => webCtx.webServer.register({
        kind: 'exact',
        path: PANEL_ROUTE,
        handler: (req, res) => servePacks(req, res, manager),
      }),
      'dspack: panel state route',
    )
    webCtx.effect(
      () => webCtx.webServer.register({
        kind: 'exact',
        path: ACTION_ROUTE,
        handler: (req, res) => {
          serveAction(req, res, manager).catch((error) => {
            if (res.headersSent) {
              res.end()
              return
            }
            writeJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
          })
        },
      }),
      'dspack: panel action route',
    )
  })
}
