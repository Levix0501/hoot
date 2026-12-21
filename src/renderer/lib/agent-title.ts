import { useMemo } from 'react'
import { agentTitleParts, type AgentTitleParts } from '../../shared/agent-models'
import { findProvider, type Agent } from '../../shared/providers'
import { useAppStore } from '../store/app-store'

/** What of an agent its title is worked out from. */
export type AgentTitleSource = Pick<Agent, 'harness' | 'providerId' | 'model' | 'effort'>

/**
 * Returns a function giving the model and effort level an agent's title
 * shows, from what the window knows now: the user's providers, the models
 * of providers and the agents' detection.
 */
export function useAgentTitle(): (agent: AgentTitleSource) => AgentTitleParts {
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const agentsState = useAppStore((state) => state.agents)
  const providers = useAppStore((state) => state.providers)
  return useMemo(
    () => (agent) =>
      agentTitleParts(
        agent,
        findProvider(providers?.providers ?? [], agent.providerId),
        agentsState?.agents.find((state) => state.id === agent.harness),
        catalogs,
      ),
    [catalogs, agentsState, providers],
  )
}
