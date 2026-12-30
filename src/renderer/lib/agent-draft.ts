import type { AgentState } from '../../shared/agents'
import { effortsOf, impliedModel, modelChoices, type AgentDraft } from '../../shared/agent-models'
import {
  canRun,
  CLAUDE_ROLES,
  leavesRolesToClaude,
  modelMapOn,
  OWN_PROVIDER_IDS,
  type Agent,
  type AgentChange,
  type ClaudeRole,
  type ModelCatalogs,
  type ModelMap,
  type Provider,
} from '../../shared/providers'
import type { CodingToolId } from '../../shared/tools'

export {
  defaultEffortOf,
  effortsOf,
  impliedModel,
  modelChoices,
  modelGroups,
  shownDraft,
} from '../../shared/agent-models'
export type { AgentDraft, AgentTitleParts } from '../../shared/agent-models'
export { agentTitleParts } from '../../shared/agent-models'

export function draftOf(agent: Agent): AgentDraft {
  return {
    harness: agent.harness,
    providerId: agent.providerId,
    name: agent.name,
    enabled: agent.enabled,
    model: agent.model,
    effort: agent.effort,
    extraArgs: agent.extraArgs,
    modelMap: agent.modelMap,
  }
}

/** Whether an agent maps Claude Code's roles to models: Claude Code on a provider of the user's. */
export function mapsRoles(harness: CodingToolId, provider: Provider | undefined): boolean {
  return harness === 'claude' && provider !== undefined && provider.own === null
}

/**
 * Whether an agent running a model leaves each of Claude Code's roles it
 * does not map to Claude Code, rather than to that model (see
 * `leavesRolesToClaude`).
 */
export function leavesRoles(
  harness: CodingToolId,
  provider: Provider | undefined,
  model: string | null,
  catalogs: ModelCatalogs,
): boolean {
  return mapsRoles(harness, provider) && leavesRolesToClaude(provider!, model, catalogs)
}

/**
 * A model map with one of Claude Code's roles given a model, or none, which
 * leaves the role to Claude Code where the agent leaves roles to it (see
 * `leavesRoles`). Elsewhere, given the model the agent runs, the role follows
 * that model again, wherever it goes.
 */
export function withRole(
  modelMap: ModelMap,
  role: ClaudeRole,
  model: string | null,
  runs: string | null,
  leaves: boolean,
): ModelMap {
  const next = { ...modelMap }
  if (model === null || (!leaves && model === runs)) delete next[role]
  else next[role] = model
  return next
}

/**
 * A model map once the agent runs another model, by whether it left the
 * roles it does not map to Claude Code before and does after (see
 * `leavesRoles`): where they followed the model it ran, the roles on that
 * model go with them, and where they follow the new one, those on that one
 * join them; the others keep their own. Where roles are left to Claude Code,
 * a role is on a model only as the user mapped it, so it keeps it.
 */
export function followMap(
  modelMap: ModelMap,
  from: string | null,
  to: string | null,
  leftBefore: boolean,
  leftAfter: boolean,
): ModelMap {
  const next: ModelMap = {}
  for (const role of CLAUDE_ROLES) {
    const model = modelMap[role]
    if (model === undefined) continue
    if ((!leftBefore && model === from) || (!leftAfter && model === to)) continue
    next[role] = model
  }
  return next
}

/**
 * The model an agent takes on another provider: its own where that one lists
 * it, else the one that one starts with. A provider of the user's lists its
 * own models, and a maker's only while it has none (see
 * `addedModels`), so that one with models of its own starts on its first.
 */
function modelOn(
  harness: CodingToolId,
  model: string | null,
  provider: Provider,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): string | null {
  const listed =
    provider.own === null && provider.models.length > 0
      ? provider.models
      : modelChoices(harness, provider, state, catalogs).map((option) => option.value)
  return model !== null && listed.includes(model)
    ? model
    : impliedModel(harness, provider, state, catalogs)
}

/**
 * An agent on another provider, from the one it was on: its model where that
 * provider lists it, else the one that provider starts with (see
 * `modelOn`); its roles' models where offered, the others following its
 * model or left to Claude Code (see `followMap`); its effort level back to
 * its model's.
 */
export function draftOnProvider(
  draft: AgentDraft,
  provider: Provider,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
  from: Provider | undefined,
): AgentDraft {
  const model = modelOn(draft.harness, draft.model, provider, state, catalogs)
  return {
    ...draft,
    providerId: provider.id,
    model,
    effort: null,
    modelMap: followMap(
      modelMapOn(draft.modelMap, provider, catalogs),
      draft.model,
      model,
      leavesRoles(draft.harness, from, draft.model, catalogs),
      leavesRoles(draft.harness, provider, model, catalogs),
    ),
  }
}

/**
 * An agent with another model: the roles that followed its model follow it
 * to the new one, or are left to Claude Code with it (see `followMap`), and
 * an effort level the new model does not take goes back to the new model's.
 */
export function draftWithModel(
  draft: AgentDraft,
  model: string,
  provider: Provider | undefined,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): AgentDraft {
  const efforts = effortsOf(draft.harness, model, provider, state, catalogs)
  const effort = draft.effort !== null && efforts.includes(draft.effort) ? draft.effort : null
  const modelMap = followMap(
    draft.modelMap,
    draft.model,
    model,
    leavesRoles(draft.harness, provider, draft.model, catalogs),
    leavesRoles(draft.harness, provider, model, catalogs),
  )
  return { ...draft, model, effort, modelMap }
}

/**
 * An agent on a harness, moved there from another one, or new, from what is
 * known of it already: on the provider it was on where the harness can run it,
 * with the model and the effort level it had there where they are offered;
 * else on the harness's own account, or while the harness is signed in to
 * none, on the first of the user's providers it can run. Its arguments and its
 * roles' models, which another harness does not take, stay behind.
 */
export function draftOnHarness(
  harness: CodingToolId,
  from: Partial<AgentDraft>,
  providers: readonly Provider[],
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): AgentDraft {
  const { name = null, enabled = true, model: had = null, effort: level = null } = from
  const blank: AgentDraft = {
    harness,
    providerId: OWN_PROVIDER_IDS[harness],
    name,
    enabled,
    model: null,
    effort: null,
    extraArgs: [],
    modelMap: {},
  }
  const runs = providers.filter((provider) => canRun(provider, harness))
  const kept = runs.find((provider) => provider.id === from.providerId)
  if (kept === undefined) {
    const first = state?.launchOptions?.signedOut === true ? runs[0] : undefined
    return first === undefined ? blank : { ...blank, providerId: first.id }
  }
  const { model } = draftOnProvider({ ...blank, model: had }, kept, state, catalogs, undefined)
  const efforts = effortsOf(harness, model, kept, state, catalogs)
  const effort = level !== null && efforts.includes(level) ? level : null
  return { ...blank, providerId: kept.id, model, effort }
}

/** What changed from one draft of an agent to another, for its saved agent to take. */
export function draftChange(before: AgentDraft, after: AgentDraft): AgentChange {
  const change: AgentChange = {}
  if (after.harness !== before.harness) change.harness = after.harness
  if (after.providerId !== before.providerId) change.providerId = after.providerId
  if (after.name !== before.name) change.name = after.name
  if (after.enabled !== before.enabled) change.enabled = after.enabled
  if (after.model !== before.model) change.model = after.model
  if (after.effort !== before.effort) change.effort = after.effort
  if (JSON.stringify(after.extraArgs) !== JSON.stringify(before.extraArgs)) {
    change.extraArgs = after.extraArgs
  }
  if (JSON.stringify(after.modelMap) !== JSON.stringify(before.modelMap)) {
    change.modelMap = after.modelMap
  }
  return change
}

/** A name as an agent keeps it: empty, or the one it would get anyway, is none. */
export function typedName(typed: string, own: string): string | null {
  const name = typed.trim()
  return name === '' || name === own ? null : name
}
