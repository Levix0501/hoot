import http from 'node:http'
import net from 'node:net'
import {
  SESSION_HEADER,
  type BrowserConsoleAnswer,
  type BrowserPageAnswer,
  type BrowserScreenshotAnswer,
  type ChatViewAskAnswer,
  type ChatViewAskReport,
  type CreatedIssueAnswer,
  type HookEventAnswer,
  type HookEventReport,
  type IssueAnswer,
  type IssueListAnswer,
  type NewHootIssue,
  type SessionAnswer,
} from '../shared/hoot-cli'
import type {
  ChatViewNextAnswer,
  ChatViewNextRequest,
  ChatViewReport,
} from '../main/session/chat-views'
import { readNdjson, writeNdjson } from '../pty-host/ndjson-stream'
import type { DaemonHookMessage, DaemonHookReply } from '../shared/pty-protocol'

/** Something hoot cannot do, and why; it ends hoot with exit code 1. */
export class CliError extends Error {}

/** How long hoot waits for Hoot to answer. */
const ANSWER_TIMEOUT_MS = 30_000

/**
 * How long hoot waits for a session to start, which may need a worktree
 * created first: a little longer than Hoot waits for its window.
 */
const SESSION_TIMEOUT_MS = 6 * 60_000

/**
 * How long hoot waits for a page beside the session to load, or for a
 * picture of it: a little longer than Hoot waits for them.
 */
const BROWSER_TIMEOUT_MS = 90_000

/**
 * How long hoot waits for Hoot to take an event of a hook. Claude Code runs
 * the hook in the background, so a hoot waiting longer would only linger.
 */
const HOOK_EVENT_TIMEOUT_MS = 5_000

/** How long Hoot may let a program that asks what to do for its session's chat view wait: longer than it does. */
const NEXT_TIMEOUT_MS = 60_000

/** Why hoot could not reach Hoot, by the error that the connection ended with. */
export function connectionProblem(error: NodeJS.ErrnoException): string {
  switch (error.code) {
    // No socket, or nothing listening on it.
    case 'ENOENT':
    case 'ECONNREFUSED':
      return 'Hoot is not running: the Hoot that started this session has quit.'
    case 'EPERM':
    case 'EACCES':
      return (
        'The system refused the connection to Hoot, which a sandbox may have blocked, such as ' +
        "Codex's at its Default and Read Only permission levels. Run hoot outside the sandbox."
      )
    default:
      return `Could not reach Hoot: ${error.message}`
  }
}

/**
 * The errors of a request that cannot have reached Hoot's server: none
 * listens, as while Hoot is closed or restarting into an update, or it was
 * closing as the request was sent.
 */
const UNREACHABLE = new Set(['ENOENT', 'ECONNREFUSED', 'EPIPE', 'ECONNRESET'])

/** A request that did not reach Hoot (see `UNREACHABLE`). */
class HootUnreachable extends CliError {}

/**
 * Asks the Hoot that started the session hoot runs in, through the socket
 * the session's environment names.
 */
export class HootClient {
  constructor(
    private readonly socket: string,
    private readonly sessionId: string,
    private readonly daemonSocket?: string,
  ) {}

  /** Every issue of the session's project. */
  listIssues(): Promise<IssueListAnswer> {
    return this.ask('GET', '/issues')
  }

  /** The issue with this number, given in decimal digits, in the session's project, or `null`. */
  issue(digits: string): Promise<IssueAnswer> {
    return this.ask('GET', `/issues/${digits}`)
  }

  /** Creates an issue in the session's project. */
  createIssue(issue: NewHootIssue): Promise<CreatedIssueAnswer> {
    return this.ask('POST', '/issues', issue)
  }

  /**
   * Starts a session for the issue with this number, given in decimal digits,
   * in the session's project, with this first message when one is given.
   */
  startSession(digits: string, prompt: string | null): Promise<SessionAnswer> {
    return this.ask(
      'POST',
      '/sessions',
      { issue: digits, ...(prompt === null ? {} : { prompt }) },
      SESSION_TIMEOUT_MS,
    )
  }

  /** The page beside the session. */
  browserPage(): Promise<BrowserPageAnswer> {
    return this.ask('GET', '/browser')
  }

  /** Opens a page beside the session, at an http or https address, once it has loaded. */
  openBrowserPage(url: string): Promise<BrowserPageAnswer> {
    return this.ask('POST', '/browser/open', { url }, BROWSER_TIMEOUT_MS)
  }

  /** Reloads the page beside the session; answers once it has loaded. */
  reloadBrowserPage(): Promise<BrowserPageAnswer> {
    return this.ask('POST', '/browser/reload', undefined, BROWSER_TIMEOUT_MS)
  }

  /** Saves a picture of the page beside the session. */
  browserScreenshot(): Promise<BrowserScreenshotAnswer> {
    return this.ask('POST', '/browser/screenshot', undefined, BROWSER_TIMEOUT_MS)
  }

  /** What the page beside the session logged since it loaded: its errors and warnings, or with `all` every message. */
  browserConsole(all: boolean): Promise<BrowserConsoleAnswer> {
    return this.ask('GET', all ? '/browser/console?all=true' : '/browser/console')
  }

  /**
   * What the user answers in the session's chat view to what its Claude Code
   * asks: waits for as long as they take, or until they answer in the
   * terminal.
   */
  askInChatView(report: ChatViewAskReport): Promise<ChatViewAskAnswer> {
    return this.ask('POST', '/chat-view/asks', report, 0)
  }

  /**
   * What Hoot wants of the program that its session's chat view shows, once
   * there is something, or after a while; rejects where Hoot knows no such
   * session.
   */
  nextInChatView(request: ChatViewNextRequest): Promise<ChatViewNextAnswer> {
    return this.taken('/chat-view/next', request, NEXT_TIMEOUT_MS)
  }

  /** Tells the session's chat view what happened; rejects where Hoot did not take it. */
  async tellChatView(report: ChatViewReport): Promise<void> {
    await this.taken('/chat-view/events', report, ANSWER_TIMEOUT_MS)
  }

  /**
   * Reports an event of a hook that Hoot added to the session's Claude Code
   * or Codex, or of the plugin Hoot gave its OpenCode. Falls back to the
   * detached pty host daemon when the event did not reach Hoot, as while Hoot
   * is closed or restarting for an update, or Hoot does not know the session:
   * the daemon keeps it for the next Hoot. Not when Hoot was only slow to
   * answer, which would have it twice.
   */
  async reportHookEvent(report: HookEventReport): Promise<HookEventAnswer> {
    let answer: HookEventAnswer
    try {
      const reply = await this.request<HookEventAnswer>(
        'POST',
        '/hook-events',
        report,
        HOOK_EVENT_TIMEOUT_MS,
      )
      if (reply.status !== 404 || !this.daemonSocket) return reply.answer
      answer = reply.answer
    } catch (error) {
      if (!(error instanceof HootUnreachable) || !this.daemonSocket) throw error
      try {
        return await this.reportHookEventToDaemon(report)
      } catch {
        throw error
      }
    }
    try {
      const fallback = await this.reportHookEventToDaemon(report)
      return fallback.ok ? fallback : answer
    } catch {
      return answer
    }
  }

  private reportHookEventToDaemon(report: HookEventReport): Promise<HookEventAnswer> {
    const daemonSocket = this.daemonSocket!
    return new Promise((resolve, reject) => {
      const socket = net.createConnection(daemonSocket)
      let settled = false
      const finish = (fn: () => void) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        detach()
        socket.destroy()
        fn()
      }
      const timer = setTimeout(
        () => finish(() => reject(new CliError('Hoot did not answer in time.'))),
        HOOK_EVENT_TIMEOUT_MS,
      )
      const detach = readNdjson(socket, (message) => {
        const reply = message as DaemonHookReply
        if (typeof reply === 'object' && reply !== null && typeof reply.ok === 'boolean') {
          finish(() => resolve(reply))
        }
      })
      socket.once('connect', () => {
        const payload: DaemonHookMessage = {
          type: 'hoot-hook',
          sessionId: this.sessionId,
          report,
        }
        writeNdjson(socket, payload)
      })
      socket.once('error', (error: NodeJS.ErrnoException) =>
        finish(() => reject(new CliError(connectionProblem(error)))),
      )
      socket.once('close', () =>
        finish(() => reject(new CliError('Hoot closed the connection before answering.'))),
      )
    })
  }

  /** Sends something, and settles with Hoot's answer once it took it; rejects where it did not. */
  private async taken<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
    const answer = await this.ask<{ ok: true } | { ok: false; message: string }>(
      'POST',
      path,
      body,
      timeoutMs,
    )
    if (!answer.ok) throw new CliError(answer.message)
    return answer as T
  }

  /** Sends a request, and settles with Hoot's answer; rejects with a `CliError` when there is none. */
  private async ask<T extends { ok: boolean }>(
    method: string,
    path: string,
    body?: unknown,
    timeoutMs: number = ANSWER_TIMEOUT_MS,
  ): Promise<T> {
    return (await this.request<T>(method, path, body, timeoutMs)).answer
  }

  /**
   * Sends a request, and settles with Hoot's answer and its HTTP status;
   * rejects with a `CliError` when there is none, a `HootUnreachable` when
   * the request never reached Hoot. With no timeout, 0, it waits for as long
   * as Hoot runs.
   */
  private request<T extends { ok: boolean }>(
    method: string,
    path: string,
    body?: unknown,
    timeoutMs: number = ANSWER_TIMEOUT_MS,
  ): Promise<{ status: number; answer: T }> {
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const headers: http.OutgoingHttpHeaders = { [SESSION_HEADER]: this.sessionId }
    if (payload !== undefined) {
      headers['content-type'] = 'application/json; charset=utf-8'
      headers['content-length'] = Buffer.byteLength(payload)
    }
    return new Promise((resolve, reject) => {
      const request = http.request(
        { socketPath: this.socket, path, method, headers, agent: false },
        (response) => {
          const chunks: Buffer[] = []
          response.on('data', (chunk: Buffer) => chunks.push(chunk))
          response.on('error', (error) => reject(new CliError(connectionProblem(error))))
          response.on('end', () => {
            try {
              resolve({
                status: response.statusCode ?? 0,
                answer: JSON.parse(Buffer.concat(chunks).toString('utf8')) as T,
              })
            } catch {
              reject(new CliError('Hoot gave an answer that hoot does not understand.'))
            }
          })
        },
      )
      request.setTimeout(timeoutMs, () =>
        request.destroy(new CliError('Hoot did not answer in time.')),
      )
      request.on('error', (error: NodeJS.ErrnoException) => {
        if (error instanceof CliError) reject(error)
        else if (UNREACHABLE.has(error.code ?? ''))
          reject(new HootUnreachable(connectionProblem(error)))
        else reject(new CliError(connectionProblem(error)))
      })
      request.end(payload)
    })
  }
}
