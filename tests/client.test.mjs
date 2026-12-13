/**
 * Client half: the browser bundle that adds the dspack-loader sidebar row and
 * the panel it opens.
 *
 * The bundle is factory-form CJS, so it is asserted by executing it in a
 * sandbox with a stand-in module loader and React: that checks the shape the
 * module system consumes, and the panel's own rendering, without a browser.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { readJson } from './helpers.mjs'

const packageRoot = path.resolve(import.meta.dirname, '..')

/** One pack summary shaped like the loader's `listPacks()` entry. */
const SAMPLE = {
  id: 'acme-review',
  name: 'Acme Review',
  path: 'E:/packs/acme-review',
  enabled: true,
  status: 'ok',
  capabilities: { skills: true, agents: true, 'mcp-http': true, 'mcp-stdio': false, commands: false, hooks: false },
  counts: { skills: 2, mcpServers: 1, agents: 2, commands: 0, hooks: 0 },
  diagnostics: [],
}

/**
 * Execute one client bundle the way the browser module system does.
 * @returns the captured bundle id, its exports, every slot registration, the
 *   client events the plugin subscribed to, and the React stand-in whose
 *   `states` array feeds each `useState` in render order.
 */
async function loadBundle() {
  const source = await readFile(path.join(packageRoot, 'lib', 'client.js'), 'utf8')
  let captured
  const registrations = []
  const events = []
  const dictionaries = new Map()
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    states: [],
    index: 0,
    useState: () => [react.states[react.index++], () => {}],
    useEffect: () => {},
    useCallback: (factory) => factory,
    useRef: (initial) => ({ current: initial ?? null }),
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  }
  const ctx = {
    effect(factory) {
      return factory()
    },
    locale: {
      register(namespace, entries) {
        dictionaries.set(namespace, entries)
        return () => dictionaries.delete(namespace)
      },
      bind(namespace) {
        return (key) => dictionaries.get(namespace)?.zh?.[key] ?? key
      },
    },
    on(event, handler) {
      events.push({ event, handler })
      return () => {}
    },
    slots: {
      inject(_name, factory) {
        return factory()
      },
      register(spec, component) {
        registrations.push({ spec, component })
        return { spec }
      },
    },
  }
  const sandbox = {
    window: { __ModuleLoader__: { load: (spec) => { captured = spec } } },
    Symbol,
    JSON,
    Array,
    Object,
    String,
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox)
  assert.notEqual(captured, undefined, 'bundle must register itself with the module loader')
  const exports = captured.factory((request) => {
    assert.equal(request, 'react', `bundle must only require the baseline React modules, got ${request}`)
    return react
  })
  exports.apply(ctx)
  return { id: captured.id, exports, registrations, events, react }
}

/**
 * Render the panel with one explicit state, log, busy marker and dialog.
 * @returns the rendered element tree.
 */
function renderPanel(bundle, state, { log = [], busy = null, dialog = null, extras = [] } = {}) {
  const Page = bundle.registrations.find((entry) => entry.spec.name === 'main').component
  bundle.react.states = [state, log, busy, dialog, ...extras]
  bundle.react.index = 0
  return Page()
}

test('package declares the client half the Web GUI loads', async () => {
  const manifest = await readJson(path.join(packageRoot, 'package.json'))
  assert.equal(manifest.exports['./client'], './lib/client.js')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.files.includes('lib/*.js'))
})

test('bundle adds one sidebar row labelled dspack-loader and the panel it opens', async () => {
  const bundle = await loadBundle()
  assert.equal(bundle.id, '@techdomain-ai/dspack-loader')
  assert.equal(bundle.exports.name, 'dspack-loader')
  assert.deepEqual(Array.from(bundle.exports.inject), ['slots', 'locale'])
  const row = bundle.registrations.find((entry) => entry.spec.name === 'sidebar.panellist')
  const panel = bundle.registrations.find((entry) => entry.spec.name === 'main')
  assert.equal(row.spec.id, 'dspack')
  assert.equal(row.spec.label(), 'dspack-loader')
  assert.equal(panel.spec.key, 'dspack')
  assert.equal(bundle.registrations.length, 3)
})

test('bundle adds one composer overlay entry for the command output popup', async () => {
  const bundle = await loadBundle()
  const overlay = bundle.registrations.find((entry) => entry.spec.name === 'conversation.input.overlay')
  assert.equal(overlay.spec.id, 'dspack-command')
  assert.equal(overlay.spec.order, 3)
  assert.equal(typeof overlay.spec.inject, 'function')
  const s1 = overlay.spec.inject('s-1')
  const s2 = overlay.spec.inject('s-2')
  assert.equal(typeof s1.popup.show, 'function')
  assert.notEqual(s1.popup, s2.popup, 'every Session owns its own popup')
  assert.equal(s1.popup, overlay.spec.inject('s-1').popup, 'one popup per Session')
})

/** Invoke the plugin's `command/executed` subscriber. */
function executed(bundle, sessionId, name, result) {
  const entry = bundle.events.find((candidate) => candidate.event === 'command/executed')
  assert.notEqual(entry, undefined, 'plugin must subscribe to command/executed')
  entry.handler(sessionId, name, result)
}

test('the popup stays closed until a /dspack command finishes', async () => {
  const bundle = await loadBundle()
  const overlay = bundle.registrations.find((entry) => entry.spec.name === 'conversation.input.overlay')
  const props = overlay.spec.inject('s-1')
  assert.equal(overlay.component(props), null)
  executed(bundle, 's-1', 'review', { kind: 'success', text: 'dspack acme-review: queued /review as a new turn.' })
  assert.equal(overlay.component(props), null, 'pack commands are not the loader’s own output')
})

test('a finished /dspack command fills its popup with the title and the body', async () => {
  const bundle = await loadBundle()
  const overlay = bundle.registrations.find((entry) => entry.spec.name === 'conversation.input.overlay')
  const props = overlay.spec.inject('s-1')
  executed(bundle, 's-1', 'dspack', { kind: 'success', text: 'dspack · /dspack\nacme-review  [ok]  Acme Review' })

  const card = overlay.component(props)
  assert.equal(card.props.className, 'dpk-pop')
  assert.equal(card.props['data-state'], 'ok')
  const header = card.children[0]
  assert.equal(header.children[0].children[0], 'dspack · /dspack')
  assert.equal(header.children[1].children[0], '完成')
  const body = card.children[1]
  assert.equal(body.type, 'pre')
  assert.equal(body.children[0], 'acme-review  [ok]  Acme Review')

  assert.equal(overlay.component(overlay.spec.inject('s-2')), null, 'another Session sees nothing')

  header.children[2].props.onClick()
  assert.equal(overlay.component(props), null, 'closing the card empties the popup')
})

test('a failing /dspack command renders the error tone', async () => {
  const bundle = await loadBundle()
  const overlay = bundle.registrations.find((entry) => entry.spec.name === 'conversation.input.overlay')
  const props = overlay.spec.inject('s-1')
  executed(bundle, 's-1', 'dspack-add', { kind: 'error', text: 'dspack · /dspack-add\npath does not exist' })
  const card = overlay.component(props)
  assert.equal(card.props['data-state'], 'error')
  assert.equal(card.children[0].children[1].children[0], '失败')
  assert.match(JSON.stringify(card), /path does not exist/)
})

test('every dspack alias opens the popup, and a new command replaces the old text', async () => {
  const bundle = await loadBundle()
  const overlay = bundle.registrations.find((entry) => entry.spec.name === 'conversation.input.overlay')
  const props = overlay.spec.inject('s-1')
  for (const name of ['dspack-list', 'dspack-status', 'dspack-rescan', 'dspack-enable', 'dspack-disable', 'dspack-add', 'dspack-remove', 'dspack-delegate']) {
    executed(bundle, 's-1', name, { kind: 'success', text: `dspack · /${name}\nfirst` })
    assert.match(JSON.stringify(overlay.component(props)), new RegExp(`/${name}`))
  }
  executed(bundle, 's-1', 'dspack-rescan', { kind: 'success', text: 'dspack · /dspack-rescan\nsecond' })
  const card = overlay.component(props)
  assert.doesNotMatch(JSON.stringify(card), /first/)
  assert.match(JSON.stringify(card), /second/)
})

test('the sidebar glyph is an inline svg sized by the slot', async () => {
  const bundle = await loadBundle()
  const Icon = bundle.registrations.find((entry) => entry.spec.name === 'sidebar.panellist').component
  const svg = Icon({ size: 18 })
  assert.equal(svg.type, 'svg')
  assert.equal(svg.props.width, 18)
  assert.equal(svg.children.length, 2)
})

test('a pack card offers details, rescan, enable/disable and remove', async () => {
  const bundle = await loadBundle()
  const page = renderPanel(bundle, { status: 'ready', total: 1, packs: [SAMPLE] })
  const cards = page.children.find((child) => Array.isArray(child))
  assert.equal(cards.length, 1)
  const card = cards[0].type(cards[0].props)
  const text = JSON.stringify(card)
  assert.match(text, /Acme Review/)
  assert.match(text, /acme-review/)
  assert.match(text, /"ok"/)
  assert.match(text, /2 skills/)
  const chips = card.children.find((child) => child?.props?.className === 'dpk-kv').children[0]
  assert.deepEqual(Array.from(chips, (chip) => chip.children[0]), ['skills', 'agents', 'mcp-http'])
  const actions = card.children.at(-1).children
  assert.deepEqual(Array.from(actions, (button) => button.props.textKey), ['panel.detail', 'panel.rescan', 'panel.disable', undefined])
  const remove = actions.at(-1)
  assert.match(remove.props.className, /dpk-danger/)
  assert.equal(remove.children[0], '删除')
})

test('a disabled pack offers enable instead of disable', async () => {
  const bundle = await loadBundle()
  const page = renderPanel(bundle, { status: 'ready', total: 1, packs: [{ ...SAMPLE, enabled: false, status: 'disabled' }] })
  const card = page.children.find((child) => Array.isArray(child))[0]
  const rendered = card.type(card.props)
  assert.match(JSON.stringify(rendered), /已禁用/)
  const actions = rendered.children.at(-1).children
  assert.deepEqual(Array.from(actions, (button) => button.props.textKey), ['panel.detail', 'panel.rescan', 'panel.enable', undefined])
})

test('every call leaves a framed record in the log', async () => {
  const bundle = await loadBundle()
  const entry = {
    action: 'rescan',
    target: 'acme-review',
    ok: true,
    text: 'dspack · re-scanned\nacme-review  [ok]  2 skills',
    at: '21:20:05',
  }
  const failed = { action: 'remove', target: 'ghost', ok: false, text: 'no dspack pack with id "ghost"', at: '21:21:00' }
  const page = renderPanel(bundle, { status: 'ready', total: 1, packs: [SAMPLE] }, { log: [failed, entry] })
  const logSection = page.children.find((child) => child?.props?.className === 'dpk-log')
  const entries = logSection.children.find((child) => Array.isArray(child))
  assert.equal(entries.length, 2)
  const okTree = entries[1].type(entries[1].props)
  assert.match(String(okTree.props.className), /^dpk-log-item$/)
  const okText = JSON.stringify(okTree)
  assert.match(okText, /重扫/)
  assert.match(okText, /acme-review/)
  assert.match(okText, /21:20:05/)
  assert.match(okText, /2 skills/)
  const badTree = entries[0].type(entries[0].props)
  assert.match(String(badTree.props.className), /dpk-bad/)
  assert.match(JSON.stringify(badTree), /no dspack pack with id/)
})

test('a details record shows its whole text instead of an inner scroll box', async () => {
  const bundle = await loadBundle()
  const detail = {
    action: 'status',
    target: 'acme-review',
    ok: true,
    text: 'acme-review  [ok]  Acme Review\n\nskills (2):\n  - one\n  - two',
    at: '21:20:05',
  }
  const rescan = { ...detail, action: 'rescan', text: 'dspack · re-scanned' }
  const page = renderPanel(bundle, { status: 'ready', total: 1, packs: [SAMPLE] }, { log: [detail, rescan] })
  const logSection = page.children.find((child) => child?.props?.className === 'dpk-log')
  const entries = logSection.children.find((child) => Array.isArray(child))

  const detailTree = entries[0].type(entries[0].props)
  const detailPre = detailTree.children.find((child) => child?.props?.className === 'dpk-log-body').children[0]
  assert.equal(detailPre.type, 'pre')
  assert.match(detailPre.props.className, /dpk-pre-full/)
  assert.match(detailPre.children[0], /skills \(2\):/)

  const rescanTree = entries[1].type(entries[1].props)
  const rescanPre = rescanTree.children.find((child) => child?.props?.className === 'dpk-log-body').children[0]
  assert.equal(rescanPre.props.className, 'dpk-pre')
})

test('the header carries the add action, and the add dialog renders its form', async () => {
  const bundle = await loadBundle()
  const page = renderPanel(bundle, { status: 'ready', total: 1, packs: [SAMPLE] }, { dialog: { kind: 'add' } })
  const header = page.children.find((child) => child?.props?.className === 'dpk-head')
  const actions = header.children.find((child) => child?.props?.className === 'dpk-actions')
  assert.equal(actions.children[0].children[0], '登记包')

  const overlay = page.children.at(-1)
  assert.equal(typeof overlay.type, 'function')
  // path, inspection, grants, error, busy
  bundle.react.states = ['', null, [], null, false]
  bundle.react.index = 0
  const dialog = overlay.type(overlay.props)
  const text = JSON.stringify(dialog)
  assert.match(text, /登记 dspack 包/)
  assert.match(text, /包目录（绝对路径）/)
  assert.match(text, /检查/)
})

test('the remove dialog names the pack and its consequence', async () => {
  const bundle = await loadBundle()
  const page = renderPanel(bundle, { status: 'ready', total: 1, packs: [SAMPLE] }, { dialog: { kind: 'remove', pack: SAMPLE } })
  const overlay = page.children.at(-1)
  bundle.react.states = [false, null]
  bundle.react.index = 0
  const text = JSON.stringify(overlay.type(overlay.props))
  assert.match(text, /删除包 · acme-review/)
  assert.match(text, /卸载/)
})

test('the panel renders its empty and error states', async () => {
  const bundle = await loadBundle()
  assert.match(
    JSON.stringify(renderPanel(bundle, { status: 'ready', total: 0, packs: [], registryPath: undefined })),
    /还没有登记任何 dspack 包/,
  )
  const failed = JSON.stringify(renderPanel(bundle, { status: 'error', packs: [], total: 0, error: '404 Not Found' }))
  assert.match(failed, /读不到 dspack 状态/)
  assert.match(failed, /404 Not Found/)
})
