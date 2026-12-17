import {
  canRun,
  catalogModelOf,
  openCodeSessionEffort,
  providerFormat,
  type Agent,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'
import { openCodeModelRef } from '../providers/opencode-config'
import type { WriterModel } from './issue-writer'

/** Hoot's agents and providers, by id, as the chat's agent is found among them (see `ProviderService`). */
export interface WriterAgents {
  agent(id: string): Agent | undefined
  provider(id: string): Provider | undefined
}

/**
 * The model the agent of `agentId` writes issues on, as its sessions of
 * OpenCode's start (see `openCodeLaunch`): its model, else its provider's
 * first, at its effort level where the model takes it. Throws, in words the
 * chat shows, for an agent that is gone or is no OpenCode one, and for one
 * whose provider is gone, cannot run in OpenCode or offers no model.
 */
export function writerModel(
  agentId: string,
  agents: WriterAgents,
  catalogs: ModelCatalogs,
): WriterModel {
  const agent = agents.agent(agentId)
  if (agent === undefined) throw new Error('The agent that writes issues is gone. Pick another.')
  if (agent.harness !== 'opencode') throw new Error('Only OpenCode agents write issues for now.')
  const provider = agents.provider(agent.providerId)
  if (provider === undefined || !canRun(provider, 'opencode')) {
    throw new Error("The agent's provider is gone.")
  }
  const ref = openCodeModelRef(provider, agent.model, catalogs)
  const slash = ref.indexOf('/')
  const id = ref.slice(slash + 1)
  if (id === '') throw new Error("The agent's provider offers no model.")
  const format = providerFormat(provider, 'opencode')
  const variant =
    provider.own !== null || format === null
      ? agent.effort
      : openCodeSessionEffort(
          agent.effort,
          catalogModelOf(catalogs, 'opencode', provider, id),
          format,
        )
  return { providerID: ref.slice(0, slash), id, variant }
}
