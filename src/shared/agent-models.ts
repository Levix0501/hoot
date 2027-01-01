import type { AgentModelOption, AgentState } from './agents'
import {
  addedModels,
  canRun,
  catalogModelOf,
  claudeDefaultEffort,
  claudeEffortsOf,
  codexDefaultEffort,
  codexEffortsOf,
  deepSeekOwnModel,
  grokEffortsOf,
  grokModelOfKey,
  namesClaudeModel,
  openCodeDefaultEffort,
  openCodeEffortsOf,
  OWN_PROVIDER_IDS,
  piEffortsOf,
  providerFirstModel,
  providerFormat,
  providerOfOpenCodeId,
  providerOfReport,
  type Agent,
  type ModelCatalogs,
  type Provider,
} from './providers'
import type { CodingToolId } from './tools'

/** An agent as its form holds it: one saved, or one being made. */
export type AgentDraft = Pick<
  Agent,
  'harness' | 'providerId' | 'name' | 'enabled' | 'model' | 'effort' | 'extraArgs' | 'modelMap'
>

/**
 * The models an agent on a provider can pick, in groups: on its harness's own
 * models, those its configuration offers, as the harness's detection read
 * them; on a provider of the user's, that provider's, and on a Custom one,
 * then those of the maker of the format the agent runs it in, Claude's at an
 * Anthropic-compatible address and OpenAI's at a Responses one (see
 * `addedModels`).
 */
export function modelGroups(
  harness: CodingToolId,
  provider: Provider | undefined,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): AgentModelOption[][] {
  if (provider === undefined) return []
  const groups: AgentModelOption[][] =
    provider.own !== null
      ? [state?.launchOptions?.models ?? []]
      : [provider.models, addedModels(harness, provider, catalogs)].map((models) =>
          models.map((model) => ({
            value: model,
            label: model,
            efforts: effortsOf(harness, model, provider, state, catalogs),
          })),
        )
  return groups.filter((group) => group.length > 0)
}

/** The models an agent on a provider can pick (see `modelGroups`). */
export function modelChoices(
  harness: CodingToolId,
  provider: Provider | undefined,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): AgentModelOption[] {
  return modelGroups(harness, provider, state, catalogs).flat()
}

/**
 * The effort levels of a model, or of the one an agent made without a model
 * runs, on a provider: on a provider of the user's, those models.dev lists
 * for the model, as each harness takes them (see `claudeEffortsOf`,
 * `codexEffortsOf`, `openCodeEffortsOf`, `piEffortsOf` and `grokEffortsOf`);
 * on the harness's own models, those its configuration gives the model.
 */
export function effortsOf(
  harness: CodingToolId,
  model: string | null,
  provider: Provider | undefined,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): string[] {
  if (provider?.own === null) {
    const runs = model ?? providerFirstModel(harness, provider, catalogs)
    if (runs === null) return []
    const listed = catalogModelOf(catalogs, harness, provider, runs)
    switch (harness) {
      case 'claude':
        return claudeEffortsOf(listed)
      case 'codex':
        return codexEffortsOf(listed)
      case 'opencode':
        return openCodeEffortsOf(listed, providerFormat(provider, harness) ?? 'anthropic')
      case 'antigravity':
        // It runs no provider of the user's.
        return []
      case 'pi':
      case 'deepseek':
        return piEffortsOf(listed)
      case 'grok':
        return grokEffortsOf(listed)
    }
  }
  const options = state?.launchOptions
  if (model === null) return options?.defaultEfforts ?? []
  return options?.models.find((option) => option.value === model)?.efforts ?? []
}

/**
 * The effort level at which an agent thinks the least, for what is to be
 * answered soon: the lowest its model is known to take, else the agent's own.
 */
export function lowestEffortOf(
  { harness, model, effort }: Pick<Agent, 'harness' | 'model' | 'effort'>,
  provider: Provider,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): string | null {
  if (provider.own === null) {
    const runs = model ?? providerFirstModel(harness, provider, catalogs)
    const listed = runs === null ? null : catalogModelOf(catalogs, harness, provider, runs)
    // A model that is not known to take any may refuse one.
    if (listed === null || listed.efforts.length === 0) return effort
  }
  return effortsOf(harness, model, provider, state, catalogs)[0] ?? effort
}

/**
 * The effort level an agent's sessions start at while it picks none, where
 * Hoot knows it: on a provider of the user's, the one Hoot starts them at,
 * for Claude Code (see `claudeDefaultEffort`), unless the model is one of
 * Claude's, which Claude Code knows itself, then the one its configuration
 * names where the model takes it, for Codex (see `codexDefaultEffort`) and
 * for OpenCode (see `openCodeDefaultEffort`); on the harness's own models,
 * the one its configuration names where the model takes it. `null` where
 * the harness picks one Hoot does not know, as Pi and DeepSeek Harness do.
 */
export function defaultEffortOf(
  harness: CodingToolId,
  model: string | null,
  provider: Provider | undefined,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): string | null {
  if (provider === undefined) return null
  const efforts = effortsOf(harness, model, provider, state, catalogs)
  const configured = state?.launchOptions?.defaultEffort?.value ?? null
  const configuredTaken = configured !== null && efforts.includes(configured) ? configured : null
  if (provider.own !== null) return configuredTaken
  switch (harness) {
    case 'claude': {
      const runs = model ?? providerFirstModel(harness, provider, catalogs)
      if (runs === null) return null
      return namesClaudeModel(runs) ? configuredTaken : claudeDefaultEffort(efforts)
    }
    case 'codex':
      return codexDefaultEffort(efforts)
    case 'opencode': {
      const runs = model ?? providerFirstModel(harness, provider, catalogs)
      return runs === null
        ? null
        : openCodeDefaultEffort(catalogModelOf(catalogs, harness, provider, runs))
    }
    case 'antigravity':
    case 'pi':
    case 'deepseek':
    case 'grok':
      return null
  }
}

/**
 * The model an agent runs on a provider while it names none: on a provider
 * of the user's, its first (see `providerFirstModel`); on the harness's own
 * models, the one the harness's configuration names where it is offered,
 * else for Claude Code Opus, which it starts with, else the first offered.
 * `null` where nothing is offered.
 */
export function impliedModel(
  harness: CodingToolId,
  provider: Provider | undefined,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): string | null {
  if (provider === undefined) return null
  if (provider.own === null) return providerFirstModel(harness, provider, catalogs)
  const options = state?.launchOptions
  if (!options) return null
  const offered = (value: string | undefined) =>
    value !== undefined && options.models.some((model) => model.value === value)
  const configured = options.defaultModel?.value
  if (offered(configured)) return configured!
  if (provider.own === 'claude' && offered('opus')) return 'opus'
  return options.models[0]?.value ?? null
}

/** An agent as the panel shows it: naming the model it runs, even one made without a model. */
export function shownDraft(
  draft: AgentDraft,
  provider: Provider | undefined,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): AgentDraft {
  return draft.model !== null
    ? draft
    : { ...draft, model: impliedModel(draft.harness, provider, state, catalogs) }
}

/** The model and effort level an agent's title shows. */
export interface AgentTitleParts {
  /** The model its sessions start with; `null` where it is not known. */
  model: string | null
  /** The effort level its sessions start at; `null` where it takes none or is not known. */
  effort: string | null
}

/**
 * The model and effort level an agent's title shows: the model its sessions
 * start with, its own or the one implied by its provider, and the effort
 * level they start at, its own or the model's default where Hoot knows it.
 */
export function agentTitleParts(
  agent: Pick<Agent, 'harness' | 'providerId' | 'model' | 'effort'>,
  provider: Provider | undefined,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): AgentTitleParts {
  const runs = provider !== undefined && canRun(provider, agent.harness) ? provider : undefined
  const shown = shownDraft(
    {
      harness: agent.harness,
      providerId: agent.providerId,
      name: null,
      enabled: true,
      model: agent.model,
      effort: agent.effort,
      extraArgs: [],
      modelMap: {},
    },
    runs,
    state,
    catalogs,
  )
  return {
    model: shown.model,
    effort: shown.effort ?? defaultEffortOf(shown.harness, shown.model, runs, state, catalogs),
  }
}

/** An agent's title as text, such as an aria-label or a search gives it: the model · effort, else the fallback. */
export function agentTitleText(parts: AgentTitleParts, fallback: string): string {
  if (parts.model === null) return fallback
  return parts.effort === null ? parts.model : `${parts.model} · ${parts.effort}`
}

/**
 * The provider and model in Hoot's own names for a model reported by `tool`
 * (`{ provider, id }`), given the session's provider for tools that do not
 * report one (Claude Code and Codex). `providerId` is `null` when OpenCode
 * reports a provider Hoot does not manage.
 */
export function hootModelOf(
  tool: CodingToolId,
  reported: { provider: string | null; id: string },
  sessionProviderId: string | null = null,
): { providerId: string | null; model: string } {
  const { provider, id } = reported
  if (tool === 'claude' || tool === 'codex' || provider === null) {
    return { providerId: sessionProviderId ?? OWN_PROVIDER_IDS[tool], model: id }
  }
  if (tool === 'opencode') {
    return { providerId: providerOfOpenCodeId(provider), model: id }
  }
  const providerId = providerOfReport(provider, tool)
  if (tool === 'pi' && providerId === OWN_PROVIDER_IDS.pi) {
    return { providerId, model: `${provider}/${id}` }
  }
  if (tool === 'deepseek' && providerId === OWN_PROVIDER_IDS.deepseek) {
    return { providerId, model: deepSeekOwnModel(provider, id) }
  }
  if (tool === 'grok' && providerId !== OWN_PROVIDER_IDS.grok) {
    // On a provider of the user's, its models go by keys Hoot gives them.
    return { providerId: sessionProviderId ?? providerId, model: grokModelOfKey(id) ?? id }
  }
  return { providerId, model: id }
}
