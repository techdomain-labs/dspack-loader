/**
 * dspack loader — a DeepSeek Harness Host plugin.
 *
 * One row owns the whole loader. It reads `$DSH_HOME/dspack/registry.json`,
 * reconciles every registered dspack against its trust fingerprint, and
 * registers that pack's skills, MCP servers, agents, commands and hooks.
 *
 * Documented per capability in `docs/`; the recipe for a pack is
 * `../dspack/SPEC.md`.
 *
 * @module @local/dspack-loader
 */

import { DspackManager } from './lib/loader.js'
import { registerPanelRoute } from './lib/web.js'

/** Cordis plugin name. */
export const name = 'dspack-loader'

/**
 * Required host services. A profile without them keeps this row inactive
 * instead of failing activation.
 */
export const inject = [
  'tools',
  'skills',
  'commands',
  'agentPresets',
  'subagents',
  'userQuestions',
  'subprocess',
]

/**
 * Load one dspack pack per registry record, plus the model and user surface.
 *
 * @param ctx host plugin context
 * @param config row config: `{ registryPath?, dshHome? }`
 */
export async function apply(ctx, config = {}) {
  const manager = new DspackManager(ctx, config ?? {})
  ctx.effect(() => () => manager.dispose(), 'dspack: registered packs')
  try {
    await manager.start()
  } catch (error) {
    ctx.logger?.error?.(`dspack: startup reconciliation failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
    throw error
  }
  // Optional: the panel exists only where the composition has a Web server.
  // A composition without one, or an older host whose context lacks the
  // optional-injection helper, must not take the loader down with it.
  try {
    registerPanelRoute(ctx, manager)
  } catch (error) {
    ctx.logger?.warn?.(`dspack: panel route unavailable: ${error instanceof Error ? error.message : String(error)}`)
  }
}
