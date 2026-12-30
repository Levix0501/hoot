import { bareModel, type ModelMap, type Provider } from './providers'
import type { CodingToolId } from './tools'

/** What the makers of models call those that are quick and cheap. */
const SMALL = /(?<![a-z])(?:haiku|mini|nano|flash|lite|small|air)(?![a-z])/i

function isSmall(model: string): boolean {
  return SMALL.test(bareModel(model))
}

/** Whose a model is, by its name: what stands before its last slash, or else its first word. */
function makerOf(model: string): string {
  const slash = model.lastIndexOf('/')
  const maker = slash === -1 ? /^[a-z]*/i.exec(model)![0] : model.slice(0, slash)
  return maker.toLowerCase()
}

/** What runs a session, as far as it says which small model there is. */
export interface SmallModelSource {
  harness: CodingToolId
  provider: Pick<Provider, 'own'>
  /** The model the session runs; `null` for its provider's default. */
  model: string | null
  /** For Claude Code, the models its roles are mapped to, and whether it runs its own for the others. */
  modelMap: ModelMap
  leavesRoles: boolean
}

/**
 * The model for small work beside a session, on the provider that runs it:
 * for Claude Code its Haiku; for the others the session's own where that is a
 * small one, or else the first such one of `offered`, by its name, sooner of
 * the same maker. Of the models an agent comes with only one of that maker is
 * taken, as the agent can lack a sign-in to the others. `null` for none.
 */
export function smallModelOf(
  { harness, provider, model, modelMap, leavesRoles }: SmallModelSource,
  offered: readonly string[],
): string | null {
  if (harness === 'claude') {
    if (provider.own !== null || leavesRoles) return 'haiku'
    if (modelMap.haiku !== undefined) return modelMap.haiku
  }
  if (model !== null && isSmall(model)) return model
  const small = offered.filter(isSmall)
  const maker = model === null ? null : makerOf(model)
  const own = small.find((one) => makerOf(one) === maker)
  return own ?? (provider.own === null ? small[0] : undefined) ?? null
}
