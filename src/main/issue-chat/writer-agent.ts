import { messages } from '../../shared/i18n/messages'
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
import { writesIssues, type WriterToolId } from '../../shared/tools'
import { openCodeModelRef } from '../providers/opencode-config'
import type { ClaudeWriterAgent } from './claude-writer'
import type { WriterModel } from './issue-writer'

/** Hoot's agents and providers, by id, as the chat's agent is found among them (see `ProviderService`). */
export interface WriterAgents {
  agent(id: string): Agent | undefined
  provider(id: string): Provider | undefined
}

/**
 * An agent of Hoot's that writes issues as its sessions would start: on its
 * provider, with its model and effort level.
 */
export interface SessionWriterAgent {
  provider: Provider
  /** The model it starts with; `null` for its provider's first, or its harness's own default. */
  model: string | null
  /** The effort level it starts at; `null` for its model's own. */
  effort: string | null
}

/**
 * The agent that writes issues, as the chat runs it: an OpenCode one on its
 * model, in the chat's server of OpenCode's (see `IssueWriter`), a Claude
 * Code one as its sessions start (see `ClaudeIssueWriter`), and one of
 * another harness as its sessions start too (see `CodexIssueWriter`,
 * `PiIssueWriter` and `AntigravityIssueWriter`).
 */
export type WriterAgent =
  | { harness: 'opencode'; model: WriterModel }
  | { harness: 'claude'; agent: ClaudeWriterAgent }
  | { harness: 'codex' | 'pi' | 'antigravity'; agent: SessionWriterAgent }

/**
 * The model an OpenCode agent writes issues on, as its sessions of
 * OpenCode's start (see `openCodeLaunch`): its model, else its provider's
 * first, at its effort level where the model takes it. Throws, in words the
 * chat shows, for a provider that offers no model.
 */
function openCodeWriterModel(
  agent: Pick<Agent, 'model' | 'effort'>,
  provider: Provider,
  catalogs: ModelCatalogs,
): WriterModel {
  const ref = openCodeModelRef(provider, agent.model, catalogs)
  const slash = ref.indexOf('/')
  const id = ref.slice(slash + 1)
  if (id === '') throw new Error(messages().tasks.writer.noModel)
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

/** What an agent runs on its provider, as a session of it starts. */
export type AgentRun = Pick<Agent, 'model' | 'effort' | 'modelMap'> & {
  harness: WriterToolId
  /** For Claude Code, whether it runs its own models for the roles not mapped (see `leavesRolesToClaude`). */
  leavesRoles: boolean
}

/** What runs as `run` says on `provider`, as the chat runs it (see `WriterAgent`). Throws where that offers no model. */
export function writerAgentOn(
  { harness, model, effort, modelMap, leavesRoles }: AgentRun,
  provider: Provider,
  catalogs: ModelCatalogs,
): WriterAgent {
  switch (harness) {
    case 'opencode':
      return { harness, model: openCodeWriterModel({ model, effort }, provider, catalogs) }
    case 'claude':
      return { harness, agent: { provider, model, effort, modelMap, leavesRoles } }
    case 'codex':
    case 'pi':
    case 'antigravity':
      return { harness, agent: { provider, model, effort } }
  }
}

/**
 * The agent of `agentId`, as the chat runs it to write issues (see
 * `WriterAgent`): one of a harness other than OpenCode as a new session of
 * it starts, on its provider, model and effort level, a Claude Code one with
 * its model map too, or at the effort level `effortOf` gives for it. Throws,
 * in words the chat shows, for an agent that is gone or writes none (see
 * `writesIssues`), and for one whose provider is gone, cannot run in its
 * harness or offers no model.
 */
export function writerAgent(
  agentId: string,
  agents: WriterAgents,
  catalogs: ModelCatalogs,
  effortOf = ({ effort }: Agent, _provider: Provider): string | null => effort,
): WriterAgent {
  const own = agents.agent(agentId)
  if (own === undefined || !writesIssues(own.harness)) {
    throw new Error(messages().tasks.writer.writerGone)
  }
  const { harness } = own
  const provider = agents.provider(own.providerId)
  if (provider === undefined || !canRun(provider, harness)) {
    throw new Error(messages().tasks.writer.providerGone)
  }
  const run: AgentRun = {
    harness,
    model: own.model,
    effort: effortOf(own, provider),
    modelMap: own.modelMap,
    leavesRoles: leavesRolesToClaude(provider, own.model, catalogs),
  }
  return writerAgentOn(run, provider, catalogs)
}
