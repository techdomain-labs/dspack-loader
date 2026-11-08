/**
 * Commands capability (DSH native): `com.deepseek.dsh/commands/<name>.md`.
 *
 * A command renders its body with the user's input and appends it as a new
 * user turn. Commands are user-only: they never enter the tool catalog.
 *
 * @module @techdomain-ai/dspack-loader/lib/commands
 */

import { randomUUID } from 'node:crypto'
import path from 'node:path'
import {
  asError,
  deepFreeze,
  isFile,
  listOneLevel,
  parseFrontmatter,
  readTextIfExists,
} from './util.js'

/** File-name grammar for commands (also the default command name). */
const COMMAND_FILE = /^[a-z0-9_-]+$/

/** Discover every command declaration under the configured roots. */
export async function discoverCommands(roots, signal) {
  const commands = []
  const diagnostics = []
  const seen = new Set()
  for (const root of roots) {
    const entries = await listOneLevel(root, signal)
    for (const entry of entries) {
      signal?.throwIfAborted()
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      const base = entry.name.slice(0, -3)
      if (!COMMAND_FILE.test(base)) {
        diagnostics.push({
          code: 'command.invalid',
          severity: 'error',
          message: `${path.join(root, entry.name)}: file name "${base}" must match [a-z0-9_-]+`,
          path: path.join(root, entry.name),
        })
        continue
      }
      const file = path.join(root, entry.name)
      const read = await readCommandFile(file, base)
      if (read.error !== undefined) {
        diagnostics.push({ code: 'command.invalid', severity: 'error', message: `${file}: ${read.error}`, path: file })
        continue
      }
      if (seen.has(read.command.name)) {
        diagnostics.push({ code: 'command.invalid', severity: 'error', message: `${file}: duplicate command "${read.command.name}" in this pack`, path: file })
        continue
      }
      seen.add(read.command.name)
      commands.push(read.command)
    }
  }
  commands.sort((left, right) => left.name.localeCompare(right.name))
  return { commands, diagnostics }
}

/** Read and validate one command file. */
export async function readCommandFile(file, base) {
  let text
  try {
    text = await readTextIfExists(file)
  } catch (error) {
    return { error: asError(error).message }
  }
  if (text === undefined) return { error: 'file disappeared while scanning' }
  const { data, body } = parseFrontmatter(text)
  const declaredName = data.name === undefined ? base : String(data.name).trim()
  if (!COMMAND_FILE.test(declaredName)) return { error: `command name "${declaredName}" must match [a-z0-9_-]+` }
  if (declaredName !== base) return { error: `frontmatter name "${declaredName}" must equal the file name "${base}"` }
  const description = typeof data.description === 'string' ? data.description.trim() : ''
  if (description === '') return { error: 'frontmatter must declare "description"' }
  const hint = typeof data['argument-hint'] === 'string' ? data['argument-hint'] : undefined
  const template = body.replace(/^\r?\n/, '')
  if (template.trim() === '') return { error: 'command body is empty' }
  return { command: { name: declaredName, description, hint, template, file } }
}

/**
 * Render one command body.
 *
 * `$$` is a literal `$`, `$ARGUMENTS` is the whole raw input, `$1`…`$9` are
 * whitespace-split arguments, and anything else stays verbatim.
 */
export function renderCommand(template, rawInput) {
  const input = rawInput ?? ''
  const args = input.trim() === '' ? [] : input.trim().split(/\s+/)
  return template.replace(/\$\$|\$ARGUMENTS|\$([1-9])/g, (whole, index) => {
    if (whole === '$$') return '$'
    if (whole === '$ARGUMENTS') return input
    const value = args[Number(index) - 1]
    return value === undefined ? whole : value
  })
}

/** Build the immutable user message a command appends to the session. */
export function createTextUserMessage(text) {
  return deepFreeze({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  })
}

/**
 * Register one command definition.
 *
 * @param ctx context carrying `commands`
 * @param command parsed command
 * @param packId owning pack id
 * @returns disposer
 */
export function registerCommand(ctx, command, packId) {
  return ctx.commands.register({
    name: command.name,
    description: command.description,
    ...(command.hint === undefined ? {} : { input: { hint: command.hint } }),
    handler(invocation) {
      const rendered = renderCommand(command.template, invocation.rawInput)
      invocation.agent.followup(createTextUserMessage(rendered))
      return {
        kind: 'success',
        text: `dspack ${packId}: queued /${command.name} as a new turn.`,
      }
    },
  })
}
