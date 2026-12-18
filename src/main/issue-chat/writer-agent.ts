import {
  canRun,
  catalogModelOf,
  leavesRolesToClaude,
  openCodeSessionEffort,
  providerFormat,
  type Agent,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'
import { openCodeModelRef } from '../providers/opencode-config'
import type { ClaudeWriterAgent } from './claude-writer'
import type { WriterModel } from './issue-writer'

/** Hoot's agents and providers, by id, as the chat's agent is found among them (see `ProviderService`). */
export interface WriterAgents {
  agent(id: string): Agent | undefined
  provider(id: string): Provider | undefined
}

/**
 * The agent that writes issues, as the chat runs it: an OpenCode one on its
 * model, in the chat's server of OpenCode's (see `IssueWriter`), a Claude
 * Code one as its sessions start (see `ClaudeIssueWriter`).
 */
export type WriterAgent =
  | { harness: 'opencode'; model: WriterModel }
  | { harness: 'claude'; agent: ClaudeWriterAgent }

/**
 * The model an OpenCode agent writes issues on, as its sessions of
 * OpenCode's start (see `openCodeLaunch`): its model, else its provider's
 * first, at its effort level where the model takes it. Throws, in words the
 * chat shows, for a provider that offers no model.
 */
function openCodeWriterModel(
  agent: Agent,
  provider: Provider,
  catalogs: ModelCatalogs,
): WriterModel {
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

/**
 * The agent of `agentId`, as the chat runs it to write issues (see
 * `WriterAgent`): a Claude Code one as a new session of it starts, on its
 * provider, model and effort level, with its model map. Throws, in words the
 * chat shows, for an agent that is gone or of another harness, and for one
 * whose provider is gone, cannot run in its harness or offers no model.
 */
export function writerAgent(
  agentId: string,
  agents: WriterAgents,
  catalogs: ModelCatalogs,
): WriterAgent {
  const agent = agents.agent(agentId)
  if (agent === undefined) throw new Error('The agent that writes issues is gone. Pick another.')
  const { harness } = agent
  if (harness !== 'opencode' && harness !== 'claude') {
    throw new Error('Only OpenCode and Claude Code agents write issues.')
  }
  const provider = agents.provider(agent.providerId)
  if (provider === undefined || !canRun(provider, harness)) {
    throw new Error("The agent's provider is gone.")
  }
  if (harness === 'opencode') {
    return { harness, model: openCodeWriterModel(agent, provider, catalogs) }
  }
  return {
    harness,
    agent: {
      provider,
      model: agent.model,
      effort: agent.effort,
      modelMap: agent.modelMap,
      leavesRoles: leavesRolesToClaude(provider, agent.model, catalogs),
    },
  }
}
