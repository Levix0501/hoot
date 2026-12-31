/**
 * What hoot, the command line program in Hoot's sessions, and the Hoot that
 * started a session tell each other. hoot asks over HTTP, through a Unix
 * domain socket (a named pipe on Windows) that only that Hoot listens on:
 *
 * - `GET /issues`: every issue of the session's project.
 * - `GET /issues/<number>`: the issue with this number, as in `#12`, if it is in the
 *   project; `null` when it is not.
 * - `POST /issues`: creates an issue in the project, from a `NewHootIssue`.
 * - `POST /sessions`: starts a session for an issue of the project, from a
 *   `SessionRequest`.
 * - `POST /hook-events`: reports an event of a hook Hoot adds to the
 *   session's Claude Code, Codex or Antigravity CLI, or a message the plugin
 *   Hoot gives the session's OpenCode, or the extension it gives its Pi,
 *   tells of, from a `HookEventReport`.
 * - `POST /chat-view/next`: what the plugin of the session's chat view, or
 *   the extension Hoot gives its Pi, is to do next, which Hoot answers once
 *   there is something (see `ChatViews`).
 * - `POST /chat-view/events`: what that plugin tells of the conversation.
 * - `POST /chat-view/asks`: the user's answer to what the session's Claude
 *   Code asks to be allowed, given in the chat view, from a
 *   `ChatViewAskReport`; Hoot answers once there is one, or it was given in
 *   the terminal.
 * - `GET /browser`: the page beside the session (see `HootBrowserPage`).
 * - `POST /browser/open`: opens a page beside the session, from a
 *   `BrowserOpenRequest`, without showing it, and answers once it has loaded.
 * - `POST /browser/reload`: reloads the page beside the session, and answers
 *   once it has loaded.
 * - `POST /browser/screenshot`: saves a picture of the page beside the
 *   session in the session's folder.
 * - `GET /browser/console`: what the page beside the session logged since it
 *   loaded; its errors and warnings, or with `?all=true` every message.
 *
 * Each request names its session in the `SESSION_HEADER` header, and each
 * answer is a JSON `HootAnswer`, or for the page beside the session a
 * `BrowserAnswer`. On Windows, the plugin of a Claude Code session's chat
 * view reaches `/chat-view/next` and `/chat-view/events` over Hoot's loopback
 * chat bridge instead, as Claude Code's mod HTTP client refuses a named pipe
 * (the `PermissionRequest` hook runs `hoot ask`, which still uses the pipe);
 * requests to the bridge carry its token in the `CHAT_BRIDGE_HEADER` header
 * (see `ChatBridge`).
 */
import type { Issue, IssuePriority, IssueStatus } from './issues'

/**
 * The variables Hoot adds to the environment of every session's process for
 * hoot, and of an OpenCode session's for the plugin Hoot gives OpenCode.
 */
export const HOOT_ENV = {
  /** The socket, or on Windows the named pipe, of the Hoot that started the session. */
  socket: 'HOOT_SOCKET',
  /**
   * The socket, or on Windows the named pipe, of the detached pty host daemon:
   * `hoot hook` falls back to it while Hoot is closed or restarting for an update.
   */
  daemonSocket: 'HOOT_DAEMON_SOCKET',
  /** The session's id, by which that Hoot knows the session's project. */
  sessionId: 'HOOT_SESSION_ID',
  /** Hoot's own executable, which runs hoot's script as Node.js. */
  node: 'HOOT_NODE',
  /** hoot's script. */
  script: 'HOOT_CLI',
  /**
   * `1` in an OpenCode session Hoot starts, and in no other session, for the
   * plugin Hoot gives OpenCode there: run by any other OpenCode, as one
   * started in a Terminal session, it reports nothing.
   */
  openCodePlugin: 'HOOT_OPENCODE_PLUGIN',
  /**
   * In an OpenCode session Hoot starts on a server of its own, the file that
   * plugin writes to where the user's next message goes, as OpenCode shows
   * it, for the session's chat view (see `OpenCodeShown`).
   */
  openCodeShown: 'HOOT_OPENCODE_SHOWN',
  /**
   * In a Claude Code session Hoot starts, the file the plugin Hoot gives it
   * writes what the session's info bar shows to (see `InfoBarReport`).
   */
  infoBarFile: 'HOOT_INFO_BAR_FILE',
  /**
   * In a Claude Code session Hoot starts with that plugin, the effort level
   * Hoot starts it at, where Hoot picks one, which the plugin reports until
   * the session's first request tells the one Claude Code sends.
   */
  infoBarEffort: 'HOOT_INFO_BAR_EFFORT',
  /**
   * In a Claude Code session Hoot starts with the plugin of the chat view on
   * Windows, the file that holds the loopback address and token of Hoot's
   * chat bridge (see `ChatBridge`): Claude Code's mod HTTP client refuses to
   * fetch over a named pipe, so the plugin reaches Hoot over 127.0.0.1 there.
   */
  chatBridge: 'HOOT_CHAT_BRIDGE',
  /**
   * In a Pi session Hoot starts on a provider of the user's, the file that
   * holds the provider, which the extension Hoot gives Pi reads (see
   * `PiSessionProvider`).
   */
  piProvider: 'HOOT_PI_PROVIDER',
  /**
   * In a run of Pi that writes or names an issue, the folders it may read
   * in, as a JSON array of whole paths, to which the extension Hoot gives Pi
   * keeps its tools.
   */
  piReadable: 'HOOT_PI_READABLE',
} as const

/** The header that names the session a request comes from. */
export const SESSION_HEADER = 'hoot-session-id'

/** The header that carries the token of Hoot's chat bridge (see `ChatBridge`). */
export const CHAT_BRIDGE_HEADER = 'hoot-chat-token'

/** The project of the session hoot runs in. */
export interface HootProject {
  id: number
  /** Its name, the last segment of its root. */
  name: string
}

/**
 * An issue to create, with its title as entered, which Hoot saves as the new
 * issue dialog does: on one line, without the whitespace around it.
 */
export interface NewHootIssue {
  title: string
  description: string
  status: IssueStatus
  priority: IssuePriority
  /**
   * The branch its worktree is made on, as given, which Hoot keeps as an
   * issue's branch is kept (see `issueBranchOf`); none when left out.
   */
  branch?: string
}

/** The longest first message a session is given, in UTF-16 code units. */
export const MAX_PROMPT_LENGTH = 1_000_000

/**
 * A session to start for an issue of the project, given by its number in
 * decimal digits; with its first message, when one is given, instead of the
 * one that points the agent to the issue's file.
 */
export interface SessionRequest {
  issue: string
  prompt?: string
}

/**
 * The events of the hooks Hoot adds to every Claude Code session it starts,
 * which hoot reports to Hoot to show what the session is doing and which
 * conversation it is in: a session started or resumed, or a new
 * conversation started in it (`SessionStart`); a session ended
 * (`SessionEnd`); Claude Code asks the user to approve a tool call or a
 * plan, or to answer a question (`PermissionRequest`); an MCP server asks
 * the user for input (`Elicitation`); a turn starts, on a message of the
 * user's or the notification that a background agent is done
 * (`UserPromptSubmit`); a turn ends (`Stop`); and a turn stops on an API
 * error (`StopFailure`). The hook Hoot adds to Codex is on `UserPromptSubmit`
 * alone, for the conversation of each message, and the plugin Hoot gives
 * OpenCode reports a `UserPromptSubmit` of the same kind for each message the
 * user sends, as hoot does for the hooks Hoot gives Antigravity CLI, which
 * run as a conversation starts and as a turn ends.
 */
export const HOOK_EVENTS = [
  'SessionStart',
  'SessionEnd',
  'PermissionRequest',
  'Elicitation',
  'UserPromptSubmit',
  'Stop',
  'StopFailure',
] as const

/**
 * The event the plugin Hoot gives OpenCode reports when the user picks
 * another model in a session, as `/models` does: the session goes on with
 * that model, of that provider, which Hoot then shows.
 */
export const MODEL_EVENT = 'ModelSelected'

/**
 * The event of the hook Hoot adds to every Claude Code session it starts
 * for `/model`, right after it switched the model: the session goes on
 * with the one picked when it is opened again. `/model` also saves the
 * model in the user's settings, as Claude Code does, which Hoot leaves as
 * they are: its other sessions each name their own model.
 */
export const MODEL_SWITCH_EVENT = 'PostModelSwitch'

/** Every event hoot reports: those of `HOOK_EVENTS`, `MODEL_EVENT` and `MODEL_SWITCH_EVENT`. */
export const REPORTED_EVENTS = [...HOOK_EVENTS, MODEL_EVENT, MODEL_SWITCH_EVENT] as const

export type HookEvent = (typeof REPORTED_EVENTS)[number]

/**
 * An event of a hook of the session's Claude Code, Codex or Antigravity CLI,
 * or of the plugin Hoot gives its OpenCode or the extension it gives its Pi,
 * as hoot reports it.
 */
export interface HookEventReport {
  /** The event, by the name the agent gives it. */
  event: HookEvent
  /**
   * When the hook's hoot started, in milliseconds since the Unix epoch: just
   * after the agent ran the hook, while the report can arrive much later.
   */
  startedAt: number
  /**
   * Whether one of Claude Code's subagents, rather than the session's own
   * agent, met the event, such as a background agent asking to run a command.
   */
  subagent: boolean
  /**
   * The turn the event belongs to, by the id Claude Code gives it (the
   * hook's `prompt_id`); `null` when the hook's input has none.
   */
  turn: string | null
  /**
   * The conversation the event belongs to, by the id the agent gives it (the
   * hook's `session_id`), which changes when `/clear` starts another.
   */
  conversationId?: string | null
  /** Why a `SessionStart` happened: `startup`, `resume`, `clear`, `compact` or `fork`. */
  source?: string | null
  /** Why a `SessionEnd` happened, such as `clear` or `exit`. */
  reason?: string | null
  /**
   * The folder the agent works in for the conversation the event belongs to
   * (the hook's `cwd`): for OpenCode, the one it records the conversation in,
   * which can be another than the session's.
   */
  folder?: string | null
  /** For `MODEL_EVENT`, the provider of the model picked, by the agent's own id of it. */
  provider?: string | null
  /**
   * For `MODEL_EVENT`, the model picked, by the agent's own id of it; for
   * `PostModelSwitch`, the model asked for, as `/model` names it; for a
   * `UserPromptSubmit` of Codex's, the model the message goes to, which
   * `/model` may have switched to.
   */
  model?: string | null
  /**
   * For a `Stop` of Claude Code's, the kinds of the background tasks it still
   * runs as the turn ends, each once, as the hook's `background_tasks` names
   * them, such as `shell`, `monitor` or `subagent`; absent while it runs none,
   * and where the input does not tell (see `stopsAtRest`).
   */
  backgroundTasks?: string[] | null
}

/**
 * The kinds of background tasks that leave Claude Code at rest while they
 * run, as its own account of what it is doing counts them: commands and
 * monitors. An agent's work, such as a subagent's or a workflow's, keeps it
 * busy, as does a kind Hoot does not know.
 */
const RESTING_BACKGROUND_TASKS: readonly string[] = ['shell', 'monitor']

/**
 * Whether a hook event tells that Claude Code's own agent ended its turn and
 * is at rest while it still runs background tasks that leave it so: the Stop
 * of a turn after which commands or monitors run on in the background, and
 * nothing else. Claude Code reports to its terminal that it works until those
 * that the turn started end, which may be never, as for a dev server.
 */
export function stopsAtRest(report: HookEventReport): boolean {
  const tasks = report.backgroundTasks
  return (
    report.event === 'Stop' &&
    !report.subagent &&
    tasks !== null &&
    tasks !== undefined &&
    tasks.length > 0 &&
    tasks.every((kind) => RESTING_BACKGROUND_TASKS.includes(kind))
  )
}

/** What Hoot answers: what was asked for, with the session's project, or why it could not be done. */
export type HootAnswer<T> =
  | ({ ok: true; project: HootProject } & T)
  | { ok: false; message: string }

export type IssueListAnswer = HootAnswer<{ issues: Issue[] }>
export type IssueAnswer = HootAnswer<{ issue: Issue | null }>
export type CreatedIssueAnswer = HootAnswer<{ issue: Issue }>
/** The session started: the root of the worktree it runs in. */
export type SessionAnswer = HootAnswer<{ worktreePath: string }>
/** Hoot took the event, or why it could not; the answer names no project. */
export type HookEventAnswer = { ok: true } | { ok: false; message: string }

/**
 * What a hook of Claude Code's `PermissionRequest` hands Hoot, for the
 * session's chat view to ask the user as the terminal does.
 */
export interface ChatViewAskReport {
  /** The hook's input, as Claude Code gives it. */
  input: unknown
  /** Whether the session was started to skip permissions, as an approved plan then does again. */
  skips: boolean
}
/** What the hook prints, by which Claude Code goes on; `null` for nothing, which leaves it to the terminal. */
export type ChatViewAskAnswer = { ok: true; decision: unknown } | { ok: false; message: string }

/**
 * The page beside a session, which hoot's browser commands work with: of the
 * browser tabs of the session's folder, the one shown or opened last.
 */
export interface HootBrowserPage {
  url: string
  /** Its title; empty while it has none. */
  title: string
  loading: boolean
  /**
   * Why it could not be opened: as Chromium says, such as
   * `ERR_CONNECTION_REFUSED`, or that there is no such file; `null` once it
   * opened.
   */
  failure: string | null
  /** The HTTP status the server answered it with, such as `404 Not Found`, when that is an error; `null` otherwise. */
  status: string | null
}

/** What hoot says of a page that could not be opened. */
export function pageFailureText(page: Pick<HootBrowserPage, 'url' | 'failure'>): string {
  return `${page.url} could not be opened: ${page.failure}`
}

/**
 * A page to open beside the session: an http or https address of this
 * computer (see `isLoopbackLink`), as a link ⌘-clicked in a session opens in
 * Hoot, or that of an HTML file (see `isHtmlFileLink`); an agent opens no
 * other site, which it could send what it read to.
 */
export interface BrowserOpenRequest {
  url: string
}

/** The levels of what a page logs, as Electron names them: `console.log` logs at `info`. */
export const CONSOLE_LEVELS = ['error', 'warning', 'info', 'debug'] as const

export type ConsoleLevel = (typeof CONSOLE_LEVELS)[number]

/**
 * What a page logged, or a resource it could not load, as Chrome's console
 * shows them: a run of the same message, from the same place, counts as one.
 */
export interface HootConsoleMessage {
  level: ConsoleLevel
  text: string
  /** Where: a script's address and line, or the address of a resource that did not load; `null` when unknown. */
  source: string | null
  /** How many times in a row it was logged. */
  count: number
}

/** What Hoot answers about the page beside the session: what was asked for, or why it could not be done. */
export type BrowserAnswer<T> = ({ ok: true } & T) | { ok: false; message: string }

export type BrowserPageAnswer = BrowserAnswer<{ page: HootBrowserPage }>
/** The picture's file, a PNG in the session's `.hoot/tmp/media`. */
export type BrowserScreenshotAnswer = BrowserAnswer<{ path: string }>
/** The last messages, oldest first, and how many earlier ones are left out. */
export type BrowserConsoleAnswer = BrowserAnswer<{
  messages: HootConsoleMessage[]
  earlier: number
}>
