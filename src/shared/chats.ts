import type { ToolsState } from './ipc'
import { sessionAgent, usableAgents, type Agent, type ProvidersState } from './providers'
import { sessionName } from './session'
import { toolStatus } from './tool-status'
import { getTool, writesIssues, type CodingToolId, type ToolId } from './tools'

/**
 * A saved session: an agent session Hoot keeps for a worktree, or for its
 * project's own folder, and shows as a closed tab of that folder while it is
 * not open, which it continues when the user opens it again. Much of the code
 * calls it a chat, as Hoot once kept chats of no project beside them.
 */
export interface SavedSessionInfo {
  id: string
  toolId: CodingToolId
  /** The folder the agent runs in: the root of its worktree, or its project's own folder. */
  folder: string
  projectRoot: string
  /** The root of the worktree it runs in, or `null` for one in the project's own folder. */
  worktreePath: string | null
  /** The agent's own id of the conversation the session is in; `null` until it is known. */
  conversationId: string | null
  /** The terminal title the agent last set in the conversation; empty until it sets one. */
  title: string
  /** The name the user gave the session, if any. */
  customName: string | null
  /** Whether the conversation has been sent a message. */
  hasMessages: boolean
  /** Milliseconds since the Unix epoch, when Hoot made the session. */
  createdAt: number
  /** Milliseconds since the Unix epoch, when the session was last opened. */
  lastOpenedAt: number
  /**
   * The provider its agent runs on (see `Provider`), which it keeps when its
   * agent changes or goes, so that its conversation goes on where it began.
   * With that one deleted, it goes on with its agent's, which it keeps from
   * then on. `null` for one made before providers, which runs on its agent's
   * own configuration until Hoot records the provider that names.
   */
  providerId: string | null
  /** The model it started with; `null` for its agent's default. */
  model: string | null
  /** The effort level it runs at; `null` for its agent's. */
  effort: string | null
  /**
   * The agent it was made with, whose effort level and extra arguments its
   * sessions take while that agent is there; `null` for none.
   */
  agentId: string | null
}

/** Optional overrides and first message when creating a new session from the composer. */
export interface NewSessionOptions {
  /** First message sent as the agent starts. */
  firstMessage?: string
  /** Override the agent's provider, when compatible with its harness. */
  providerId?: string
  /** Override the agent's model. */
  model?: string | null
  /** Override the agent's effort level. */
  effort?: string | null
}

/**
 * A saved session the user archived: out of the sidebar until it is
 * unarchived or deleted for good from the settings' Archive page.
 */
export interface ArchivedSessionInfo extends SavedSessionInfo {
  /** Milliseconds since the Unix epoch, when the user archived it. */
  archivedAt: number
}

/**
 * Whether a saved session is in its project's own folder, which the
 * project's row stands for, rather than in one of its worktrees.
 */
export function inProjectFolder(chat: Pick<SavedSessionInfo, 'worktreePath'>): boolean {
  return chat.worktreePath === null
}

/** The name Hoot shows for a saved session: the one the user gave it, else the agent's title, else the agent's name. */
export function chatName(chat: {
  toolId: ToolId
  title: string
  customName: string | null
}): string {
  return sessionName(chat)
}

/**
 * The agents a new session can use (see `usableAgents`): those of the coding
 * tools the last detection found installed. Until the first detection has
 * finished, and until the agents are known, none is.
 */
export function usableChatAgents(tools: ToolsState, providers: ProvidersState | null): Agent[] {
  if (providers === null) return []
  return usableAgents(providers, (harness) => toolStatus(tools, getTool(harness)) === 'available')
}

/**
 * Whether the agents are still being found for the first time since Hoot
 * started. A later detection leaves the last one's results in place, which
 * what starts a session uses meanwhile.
 */
export function firstDetectionRunning(tools: ToolsState): boolean {
  return tools.detecting && tools.tools.length === 0
}

/**
 * Whether the agents are still being found for the first time since Hoot
 * started: the coding tools installed (see `firstDetectionRunning`), and the
 * agents, until the window has them.
 */
export function agentsChecking(tools: ToolsState, providers: ProvidersState | null): boolean {
  return firstDetectionRunning(tools) || providers === null
}

/**
 * The agent a new session uses: the one asked for, by id, when it is among the
 * usable ones, else the first of them; `null` when no agent is usable. Without
 * one asked for, the agent marked Default.
 */
export function chatAgent(
  tools: ToolsState,
  providers: ProvidersState | null,
  asked: string | null = null,
): Agent | null {
  return sessionAgent(usableChatAgents(tools, providers), asked)
}

/** The agent that names a task: as `chatAgent`, among those that can (see `writesIssues`). */
export function namingAgent(
  tools: ToolsState,
  providers: ProvidersState | null,
  asked: string | null = null,
): Agent | null {
  return sessionAgent(
    usableChatAgents(tools, providers).filter(({ harness }) => writesIssues(harness)),
    asked,
  )
}
