/**
 * Small, dependency-free helpers shared by the dspack loader.
 *
 * The loader is a Host plugin installed outside the DSH installation, so it
 * imports only Node builtins: every Harness interaction goes through `ctx`
 * services instead of `@deepseek-ai/*` modules.
 *
 * @module @techdomain-ai/dspack-loader/lib/util
 */

import { createHash } from 'node:crypto'
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'

/** Rename a thrown value into `Error`. */
export function asError(value) {
  return value instanceof Error ? value : new Error(String(value))
}

/** Absolute path using forward slashes, the form stored in the registry. */
export function toPosixPath(value) {
  return value.split(path.sep).join('/')
}

/** Normalize an absolute or relative path into the registry form. */
export function normalizePath(value) {
  return toPosixPath(path.resolve(value))
}

/** Read a UTF-8 text file, returning `undefined` for a missing file. */
export async function readTextIfExists(file) {
  try {
    return await fsp.readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'EISDIR' || error?.code === 'ENOTDIR') return undefined
    throw error
  }
}

/** Read and parse a JSON file, returning `undefined` for a missing file. */
export async function readJsonIfExists(file) {
  const text = await readTextIfExists(file)
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${file}: invalid JSON (${asError(error).message})`)
  }
}

/** Whether the path exists and is a directory. */
export async function isDirectory(target) {
  try {
    return (await fsp.stat(target)).isDirectory()
  } catch {
    return false
  }
}

/** Whether the path exists and is a regular file. */
export async function isFile(target) {
  try {
    return (await fsp.stat(target)).isFile()
  } catch {
    return false
  }
}

/** Recursively list regular files under `root`, sorted by relative path. */
export async function listFilesRecursive(root, signal) {
  const found = []
  const walk = async (dir) => {
    signal?.throwIfAborted()
    let entries
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.isFile()) found.push(full)
    }
  }
  await walk(root)
  return found.sort()
}

/** One level of directory entries inside `root`, files and directories. */
export async function listOneLevel(root, signal) {
  signal?.throwIfAborted()
  try {
    return await fsp.readdir(root, { withFileTypes: true })
  } catch {
    return []
  }
}

/** Resolve `target` against `root` and require the real path to stay inside it. */
export async function resolveInside(root, target, { mustExist = true } = {}) {
  const absolute = path.resolve(root, target)
  const rootReal = await fsp.realpath(root).catch(() => root)
  if (mustExist) {
    let real
    try {
      real = await fsp.realpath(absolute)
    } catch {
      return undefined
    }
    const relative = path.relative(rootReal, real)
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) return real
    return undefined
  }
  // The target may not exist yet (optional mcp.json, hooks.json, an icon).
  // Resolve the nearest existing ancestor, then re-append the missing tail so
  // containment is checked against a real path instead of a half-resolved one.
  let cursor = absolute
  const missing = []
  while (true) {
    try {
      const real = await fsp.realpath(cursor)
      const candidate = missing.length === 0 ? real : path.join(real, ...missing.slice().reverse())
      const relative = path.relative(rootReal, candidate)
      if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) return candidate
      return undefined
    } catch {
      const parent = path.dirname(cursor)
      if (parent === cursor) return undefined
      missing.push(path.basename(cursor))
      cursor = parent
    }
  }
}

/** sha256 hex digest of one string or Buffer. */
export function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

/**
 * The dspack fingerprint: per-file `sha256(relativePath + "\0" + content)`,
 * sorted by relative path, then hashed again. Missing files use a placeholder
 * so a deletion changes the digest exactly like an edit.
 *
 * @param root pack root (absolute)
 * @param relativePaths pack-relative file paths, already resolved
 * @returns `{ fingerprint: 'sha256:<hex>', files: Record<relativePath, hex> }`
 */
export async function fingerprintFiles(root, relativePaths) {
  const sorted = [...new Set(relativePaths)].sort((left, right) => left.localeCompare(right))
  const lines = []
  const files = {}
  for (const relative of sorted) {
    const file = path.join(root, relative)
    let content
    try {
      content = await fsp.readFile(file)
    } catch {
      content = Buffer.from('\u0000<missing>\u0000')
    }
    const digest = sha256(content)
    files[relative] = digest
    lines.push(`${relative}\u0000${digest}`)
  }
  return { fingerprint: `sha256:${sha256(lines.join('\n'))}`, files }
}

/** Write `value` as JSON atomically: temp file in the same directory, then rename. */
export async function atomicWriteJson(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`
  await fsp.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await fsp.rename(temp, file)
}

/** Deep-freeze a JSON value, matching the immutable shapes the Harness stores. */
export function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

/** Render content blocks as plain text for tool output and command results. */
export function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter((block) => block && block.type === 'text')
    .map((block) => block.text)
    .join('')
}

/** Serialize a tool result for a hook envelope, capped at `limit` bytes. */
export function truncateJson(value, limit) {
  let text
  try {
    text = JSON.stringify(value ?? null)
  } catch {
    text = String(value)
  }
  if (text.length <= limit) return { text, truncated: false }
  return { text: text.slice(0, limit), truncated: true }
}

/**
 * Environment keys that must never reach a hook subprocess implicitly:
 * `DSH_*` owns harness-internal state and the rest carry credentials.
 */
const CREDENTIAL_KEY = /(TOKEN|SECRET|PASSWD|PASSWORD|CREDENTIAL|PRIVATE[_-]?KEY|API[_-]?KEY|ACCESS[_-]?KEY|AUTH)/i

/** Copy `env` without credentials or `DSH_*` names. */
export function scrubEnv(env = process.env) {
  const result = {}
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (key.startsWith('DSH_')) continue
    if (key.startsWith('DSPACK_')) continue
    if (CREDENTIAL_KEY.test(key)) continue
    result[key] = value
  }
  return result
}

/** Expand `${DSPACK_ROOT}`-style references in one env value. */
export function expandEnvValue(value, variables) {
  return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (whole, name) => {
    const replacement = variables[name]
    return replacement === undefined ? whole : replacement
  })
}

/**
 * Parse YAML-ish frontmatter used by SKILL.md, agent and command files.
 * Supports scalars, quoted strings, inline `[a, b]` lists, one nested map
 * level, and `|` / `>` block scalars — enough for every documented field.
 *
 * @param text complete file text
 * @returns `{ data, body, hasFrontmatter }`
 */
export function parseFrontmatter(text) {
  const normalized = text.replace(/^\uFEFF/, '')
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(normalized)
  if (match === null) return { data: {}, body: normalized, hasFrontmatter: false }
  return {
    data: parseYamlLite(match[1]),
    body: normalized.slice(match[0].length),
    hasFrontmatter: true,
  }
}

/** Parse the small YAML subset documented for dspack frontmatter. */
export function parseYamlLite(source) {
  const lines = source.split(/\r?\n/)
  const root = {}
  const stack = [{ indent: -1, value: root }]
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]
    if (raw.trim() === '' || /^\s*#/.test(raw)) continue
    const indent = raw.match(/^\s*/)[0].length
    const line = raw.trim()
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop()
    let parent = stack[stack.length - 1].value
    if (line.startsWith('- ')) {
      if (Array.isArray(parent)) {
        parent.push(parseScalar(line.slice(2).trim()))
      } else {
        const keys = Object.keys(parent)
        const last = keys[keys.length - 1]
        if (last === undefined) continue
        if (!Array.isArray(parent[last])) parent[last] = []
        parent[last].push(parseScalar(line.slice(2).trim()))
      }
      continue
    }
    const separator = line.indexOf(':')
    if (separator <= 0) continue
    const key = unquoteScalar(line.slice(0, separator).trim())
    const rest = line.slice(separator + 1).trim()
    if (rest === '') {
      const nextLine = nextContentLine(lines, index + 1)
      if (nextLine !== undefined && nextLine.trim().startsWith('- ')) {
        const child = []
        parent[key] = child
        stack.push({ indent, value: child })
        continue
      }
      const child = {}
      parent[key] = child
      stack.push({ indent, value: child })
      continue
    }
    if (rest === '|' || rest === '>') {
      const block = []
      let cursor = index + 1
      while (cursor < lines.length) {
        const next = lines[cursor]
        if (next.trim() !== '' && next.match(/^\s*/)[0].length <= indent) break
        block.push(next.slice(Math.min(indent + 2, next.length)))
        cursor += 1
      }
      index = cursor - 1
      parent[key] = rest === '|' ? block.join('\n') : block.join(' ').trim()
      continue
    }
    parent[key] = parseScalar(rest)
  }
  return root
}

/** Next non-blank, non-comment line at or after `from`. */
function nextContentLine(lines, from) {
  for (let index = from; index < lines.length; index += 1) {
    const raw = lines[index]
    if (raw.trim() === '' || /^\s*#/.test(raw)) continue
    return raw
  }
  return undefined
}

/** Parse one inline YAML scalar. */
export function parseScalar(raw) {
  const value = raw.trim()
  if (value === 'true') return true
  if (value === 'false') return false
  if (value === 'null' || value === '~') return null
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim()
    if (inner === '') return []
    return inner.split(',').map((item) => unquoteScalar(item.trim()))
  }
  if (/^['"]/.test(value)) return unquoteScalar(value)
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value)
  return value
}

/** Remove matching single or double quotes from one scalar. */
export function unquoteScalar(value) {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"')
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'")
  }
  return value
}

/** Deterministic, filesystem-safe short suffix for a path. */
export function shortPathHash(value) {
  return sha256(value).slice(0, 4)
}

/** Whether `name` is kebab-case. */
export function isKebabCase(name) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)
}

/** Existing directory check used while validating roots. */
export function directoryExists(target) {
  return existsSync(target)
}
