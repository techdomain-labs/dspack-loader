/**
 * dspack tool gate — the preset-scoped half of the loader.
 *
 * An `expose: session` agent preset ends its composition with a row that
 * mounts this module with `{ gate: { allow } }`. The instance registers a
 * tool restriction in the preset's own scope: inherited (global and ancestor)
 * tools outside the allow list disappear from that agent, while the preset's
 * own tool rows stay. That is the exact split `tools.restrict` implements.
 *
 * It lives in its own module on purpose: the preset tree mounts it, and the
 * Harness module loader cannot hot-reload a module mounted outside the root
 * Loader tree. Keeping the gate here means editing the loader's `lib/*.js`
 * (the code that actually changes) never forces a restart.
 *
 * @module @techdomain-ai/dspack-loader/gate
 */

/** Only the tool registry is required. */
export const inject = ['tools']

/**
 * Restrict inherited tools for one preset scope.
 *
 * The deny set is recomputed on every `tools/change`: global tools registered
 * after the preset was activated — this loader's `dspack_*` surface, MCP
 * clients of other packs — must not leak into an agent that declared its tools.
 *
 * @param ctx preset-scoped host context
 * @param config row config; `{ gate: { allow: string[] } }`
 */
export function apply(ctx, config = {}) {
  const allow = new Set(Array.isArray(config?.gate?.allow) ? config.gate.allow.map(String) : [])
  let lift
  let signature
  let applying = false
  const sync = () => {
    if (applying) return
    let globalNames
    try {
      // 0.3.0 dropped the `schemas()` inventory read: `getAll()` on the
      // unscoped view lists the effective entries the root offers, which is
      // the same global name set this deny list is computed from.
      globalNames = ctx.tools.getAll().map((tool) => tool.name)
    } catch {
      return
    }
    const deny = globalNames.filter((name) => !allow.has(name)).sort()
    const next = deny.join('\u0000')
    if (next === signature) return
    signature = next
    applying = true
    try {
      lift?.()
      lift = deny.length === 0 ? undefined : ctx.tools.restrict({ deny })
    } finally {
      applying = false
    }
  }
  ctx.effect(() => {
    sync()
    const off = ctx.on('tools/change', () => sync())
    return () => {
      off()
      lift?.()
      lift = undefined
    }
  }, 'dspack: preset tool gate')
}
