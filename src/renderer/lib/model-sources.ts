import { useMemo } from 'react'
import { agentTitleParts, modelChoices, type AgentTitleParts } from '../../shared/agent-models'
import type { AgentModelOption, AgentState } from '../../shared/agents'
import {
  canRun,
  catalogModelIds,
  findProvider,
  ownProvider,
  planCatalog,
  providerPlan,
  type Agent,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'
import type { CodingToolId } from '../../shared/tools'
import { useAppStore } from '../store/app-store'

/** Where models of a harness come from: its own account, or a provider of the user's that it can run. */
export interface ModelSource {
  provider: Provider
  /** Those an agent of the harness can start with. */
  models: AgentModelOption[]
  /** Those the provider serves besides, which the user has not picked for it. */
  more: string[]
  /** Why the harness offers none on its own account, where Hoot knows it. */
  note: 'reading' | 'signed-out' | null
}

/** Why a harness offers no models on its own account: they are being read, or it is signed in to none. */
function ownNote(state: AgentState | undefined): ModelSource['note'] {
  if (state === undefined || state.readingLaunchOptions || (state.checking && !state.detected)) {
    return 'reading'
  }
  return state.launchOptions?.signedOut === true ? 'signed-out' : null
}

function sourceOf(
  harness: CodingToolId,
  provider: Provider,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): ModelSource {
  const models = modelChoices(harness, provider, state, catalogs)
  if (provider.own !== null) {
    return { provider, models, more: [], note: models.length > 0 ? null : ownNote(state) }
  }
  const found = providerPlan(provider)
  const served =
    found === undefined ? [] : catalogModelIds(catalogs, planCatalog(found.preset, found.plan))
  const listed = new Set(models.map(({ value }) => value))
  return { provider, models, more: served.filter((id) => !listed.has(id)), note: null }
}

/** Where the models of a harness come from: its own account first, then the user's providers. */
export function modelSources(
  harness: CodingToolId,
  providers: readonly Provider[],
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): ModelSource[] {
  return [ownProvider(harness), ...providers.filter((provider) => canRun(provider, harness))].map(
    (provider) => sourceOf(harness, provider, state, catalogs),
  )
}

/**
 * What there is to say of where an agent starts: that its provider is gone or
 * cannot run its harness, that its harness is signed in to no account, that
 * its harness's models are being read while it names none, or that its model
 * is not offered any more.
 */
export type StartNote = 'provider' | 'signed-out' | 'reading' | 'model'

export function startNote(
  { harness, model }: Pick<Agent, 'harness' | 'model'>,
  provider: Provider | undefined,
  state: AgentState | undefined,
  catalogs: ModelCatalogs,
): StartNote | null {
  if (provider === undefined || !canRun(provider, harness)) return 'provider'
  const { models, note } = sourceOf(harness, provider, state, catalogs)
  if (note === 'signed-out' || model === null) return note
  // On its own account, a harness that offers none does not say which it has.
  const known = provider.own === null || models.length > 0
  return known && !models.some(({ value }) => value === model) ? 'model' : null
}

/** A harness as the Agents and the Harnesses pages found it; `undefined` until they have. */
export function useHarnessState(harness: CodingToolId): AgentState | undefined {
  return useAppStore((state) => state.agents?.agents.find(({ id }) => id === harness))
}

/** A provider by its id: one of the user's, or a harness's own account. */
export function useProvider(id: string): Provider | undefined {
  const providers = useAppStore((state) => state.providers?.providers)
  return useMemo(() => findProvider(providers ?? [], id), [providers, id])
}

export function useModelSources(harness: CodingToolId): ModelSource[] {
  const providers = useAppStore((state) => state.providers?.providers)
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const state = useHarnessState(harness)
  return useMemo(
    () => modelSources(harness, providers ?? [], state, catalogs),
    [harness, providers, state, catalogs],
  )
}

/** Where an agent starts: its provider, the model and the effort level, and what there is to say of them. */
export function useAgentStart(
  agent: Pick<Agent, 'harness' | 'providerId' | 'model' | 'effort'>,
): AgentTitleParts & { provider: Provider | undefined; note: StartNote | null } {
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const provider = useProvider(agent.providerId)
  const state = useHarnessState(agent.harness)
  return {
    provider,
    ...agentTitleParts(agent, provider, state, catalogs),
    note: startNote(agent, provider, state, catalogs),
  }
}
