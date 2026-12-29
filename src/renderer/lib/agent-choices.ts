import { agentsChecking, chatAgent, usableChatAgents } from '../../shared/chats'
import { messages } from '../../shared/i18n/messages'
import { agentName, findProvider, providerMark } from '../../shared/providers'
import { parseRemotePath, type RemoteAgent } from '../../shared/remote'
import type { QueuedAgent } from '../../shared/work-queue'
import { useAppStore } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { useAgentTitle } from './agent-title'
import { toast } from './toast'

/**
 * An agent that can start a session, as the menus list it: titled with the
 * model it runs and its effort level, or else by its name, its harness's
 * icon badged with its provider's mark.
 */
export type AgentChoice = Omit<RemoteAgent, 'isDefault'>

/** The agents a menu offers; `null` while they are being checked for. */
export type AgentChoices = readonly AgentChoice[] | null

/** This computer's agents that can start a session (see `usableChatAgents`). */
export function useAgentChoices(): AgentChoices {
  const tools = useAppStore((state) => state.tools)
  const providers = useAppStore((state) => state.providers)
  const launchSettings = useAppStore((state) => state.launchSettings)
  const titleOf = useAgentTitle()
  if (agentsChecking(tools, providers) || providers === null) return null
  return usableChatAgents(tools, providers, launchSettings).map((agent) => {
    const provider = findProvider(providers.providers, agent.providerId)
    return {
      id: agent.id,
      harness: agent.harness,
      name: agentName(agent, providers),
      ...titleOf(agent),
      mark: provider === undefined || provider.own !== null ? null : providerMark(provider),
    }
  })
}

/**
 * The agent used where the one picked is `picked`, by its id (see
 * `chatAgent`, or what `find` is given for it), as the menus list it: `null`
 * without any, and `undefined` while they are being checked for.
 */
export function usePickedAgent(
  picked: string | null,
  find: typeof chatAgent = chatAgent,
): AgentChoice | null | undefined {
  const agents = useAgentChoices()
  const id = useAppStore(
    ({ tools, providers, launchSettings }) => find(tools, providers, launchSettings, picked)?.id,
  )
  return agents === null ? undefined : (agents.find((agent) => agent.id === id) ?? null)
}

/** An agent of this computer's, as an issue is queued for it, by its id; `null` once it is gone. */
export function queuedAgent(agentId: string): QueuedAgent | null {
  const { providers } = useAppStore.getState()
  const agent = providers?.agents.find((candidate) => candidate.id === agentId)
  if (providers === null || agent === undefined) return null
  return {
    id: agent.id,
    name: agentName(agent, providers),
    harness: agent.harness,
    providerId: agent.providerId,
  }
}

/** Another computer's agents, as it last listed them: `null` until it did. */
export function useRemoteAgentChoices(computerId: string | null): AgentChoices {
  return (
    useRemoteStore(
      (state) => state.remote?.computers.find((computer) => computer.id === computerId)?.agents,
    ) ?? null
  )
}

/** The agents that can start a session in a folder of a project: those of the computer it is on. */
export function useProjectAgentChoices(projectRoot: string): AgentChoices {
  const computerId = parseRemotePath(projectRoot)?.computerId ?? null
  const own = useAgentChoices()
  const remote = useRemoteAgentChoices(computerId)
  return computerId === null ? own : remote
}

/** Shows the Agents page, where an agent can be set up, as none can do what `failure` says failed. */
export function setUpAgent(failure: string): void {
  toast.error(failure, { description: messages().common.setUpAgentFirst })
  useAppStore.getState().showSettings('agents')
}
