import type { AgentOperationSummary } from './agents'
import { messages } from './i18n/messages'
import { getTool, type ToolId } from './tools'

/** How a session's process ended. */
export interface SessionExit {
  /** Exit code when the process exited on its own, otherwise `null`. */
  code: number | null
  /** Name of the terminating signal (for example `SIGKILL`), otherwise `null`. */
  signal: string | null
  /** The terminal host stopped unexpectedly while the session was running. */
  abnormal: boolean
}

export type SessionStatus = 'running' | 'exited'

export interface SessionInfo {
  id: string
  /** The project's root. */
  projectRoot: string
  /** The root of the project's worktree the session runs in, or `null` for the main worktree. */
  worktreePath: string | null
  /**
   * The saved session whose agent the session runs, in one of the project's
   * worktrees; `null` for every other session.
   */
  savedSessionId: string | null
  toolId: ToolId
  /**
   * The provider its agent runs on (see `Provider`); `null` for a Terminal
   * session, and for an agent on its own configuration.
   */
  providerId: string | null
  /**
   * The issue the session was started for, which Claude Code was sent when
   * it started; `null` for any other session.
   */
  issueId: number | null
  status: SessionStatus
  exit: SessionExit | null
  /**
   * For a Terminal session, the name of the program in the foreground of its
   * terminal, which names the session: its shell, or a command the shell
   * runs, such as `vim`; `null` until it is known, and for any other session.
   */
  program: string | null
  /**
   * Told as the session starts, in what starting it returns and in the news
   * that it started, and nowhere else: its agent was sent a first message,
   * which it goes on to work on once it is ready.
   */
  sentFirstMessage?: boolean
  /**
   * Whether a session of this computer's other than a Claude Code one can be
   * shown as a chat once its agent is ready, as a Codex session with an app
   * server of its own can, an OpenCode session on Hoot's server, and a Pi
   * session with Hoot's extension.
   */
  chatView?: true
}

/**
 * Whether the process exited normally, with exit code 0. Such a session closes
 * on its own; a session that ended any other way stays until it is closed.
 */
export function isNormalExit(exit: SessionExit): boolean {
  return !exit.abnormal && exit.signal === null && exit.code === 0
}

/** A sentence that says how the session ended, shown below its terminal. */
export function describeExit(exit: SessionExit): string {
  const { exits } = messages().sessions
  if (exit.abnormal) return exits.hostStopped
  if (exit.signal) return exits.signal(exit.signal)
  return exits.code(exit.code)
}

/**
 * The marks Claude Code puts, followed by a space, before the text of the
 * terminal titles it sets: one while it is idle and two it alternates between
 * while it works.
 */
const CLAUDE_CODE_TITLE_MARKS = ['✳', '◐', '◑']

/** The marks of `CLAUDE_CODE_TITLE_MARKS` that Claude Code alternates between while it works. */
const CLAUDE_CODE_WORKING_MARKS = ['◐', '◑']

/**
 * Whether a terminal title says that Claude Code is working: it starts with
 * one of the marks Claude Code alternates between while it works, followed
 * by a space.
 */
export function isClaudeCodeWorkingTitle(title: string): boolean {
  return CLAUDE_CODE_WORKING_MARKS.some((mark) => title.startsWith(`${mark} `))
}

/**
 * The terminal titles Pi sets: `π - ` and its folder's name, after the name
 * the conversation was given, as with `/name`, where it has one.
 */
const PI_TITLE = /^π - (?:(.+) - )?[^]*$/

/**
 * The name of a session that the user has not named. A Terminal session's is
 * the name of the program in the foreground of its terminal (`program`), as
 * VS Code names its terminals by default: the titles shells set mostly give
 * the folder, as fish's `~/D/p/hoot` does, in a form hard to read. Any other
 * session's is its terminal title, with Claude Code's status mark removed,
 * and of Pi's, the name of its conversation alone, without its folder's,
 * none where it has none. Either way, the tool's name when that leaves no
 * text.
 */
export function defaultSessionName(
  toolId: ToolId,
  title: string,
  program: string | null = null,
): string {
  let text = toolId === 'shell' ? (program ?? '') : title
  if (toolId === 'claude') {
    const mark = CLAUDE_CODE_TITLE_MARKS.find((candidate) => text.startsWith(`${candidate} `))
    if (mark) text = text.slice(mark.length + 1)
  }
  if (toolId === 'pi') {
    const named = PI_TITLE.exec(text)
    if (named) text = named[1] ?? ''
  }
  return text === '' ? getTool(toolId).label : text
}

/** The name Hoot shows for a session: the one the user gave it, if any. */
export function sessionName(session: {
  toolId: ToolId
  title: string
  /** See `SessionInfo.program`. */
  program?: string | null
  customName: string | null
}): string {
  return (
    session.customName ?? defaultSessionName(session.toolId, session.title, session.program ?? null)
  )
}

/**
 * Why Hoot asks before it quits: the user quits it, ending its sessions; it
 * restarts into a newer version of itself; or the user quits it for the
 * first time while sessions run, which keep running in the background, as
 * Hoot tells them once.
 */
export type QuitReason = 'quit' | 'update' | 'background'

/** The question the quit confirmation asks. */
export function quitQuestion(reason: QuitReason): string {
  const { quit } = messages()
  return reason === 'update' ? quit.titleToUpdate : quit.title
}

/** What the quit confirmation says about the sessions that are still running. */
export function describeRunningSessions(count: number, reason: QuitReason): string {
  const { quit } = messages()
  return reason === 'background'
    ? quit.background(count)
    : quit.sessions(count, reason === 'update')
}

/**
 * What the quit confirmation says about the agents being installed or
 * updated, and those waiting to be, which quitting stops.
 */
export function describeAgentOperations(
  operations: readonly AgentOperationSummary[],
  reason: QuitReason,
): string {
  const { quit } = messages()
  const clauses = operations.map(({ label, kind, waiting }) =>
    (waiting ? quit.waits : quit.runs)[kind](label),
  )
  return quit.stopsOperations(clauses, reason === 'update')
}

/**
 * Everything the quit confirmation says: about the agents being installed or
 * updated, if any, then about the running sessions, if any.
 */
export function describeQuit(
  runningSessions: number,
  reason: QuitReason,
  operations: readonly AgentOperationSummary[],
): string {
  const parts: string[] = []
  if (operations.length > 0) parts.push(describeAgentOperations(operations, reason))
  if (runningSessions > 0) parts.push(describeRunningSessions(runningSessions, reason))
  return parts.join(messages().common.sentenceGap)
}

/**
 * The label of the button that confirms quitting: it ends the running
 * sessions, or, with none, stops what is being installed or updated; when
 * the sessions keep running in the background, it only quits.
 */
export function quitConfirmationLabel(count: number, reason: QuitReason): string {
  const { quit } = messages()
  if (reason === 'background') return quit.quit
  if (count === 0) return reason === 'quit' ? quit.stopAndQuit : quit.stopAndRestart
  return reason === 'quit' ? quit.endAndQuit(count) : quit.endAndRestart(count)
}
