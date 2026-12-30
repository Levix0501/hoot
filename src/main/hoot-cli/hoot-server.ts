import fs from 'node:fs'
import http from 'node:http'
import { z } from 'zod'
import { isHtmlFileLink, isLoopbackLink } from '../../shared/browser'
import {
  REPORTED_EVENTS,
  SESSION_HEADER,
  type BrowserAnswer,
  type BrowserConsoleAnswer,
  type BrowserOpenRequest,
  type BrowserPageAnswer,
  type BrowserScreenshotAnswer,
  type ChatViewAskAnswer,
  type CreatedIssueAnswer,
  type HookEventAnswer,
  type HookEventReport,
  type HootAnswer,
  type HootProject,
  MAX_PROMPT_LENGTH,
  type IssueAnswer,
  type IssueListAnswer,
  type NewHootIssue,
  type SessionAnswer,
  type SessionRequest,
} from '../../shared/hoot-cli'
import type { Project } from '../../shared/ipc'
import { issueBranchOf } from '../../shared/issue-worktrees'
import { issueIdentifier, oneLineTitle, type Issue } from '../../shared/issues'
import { startBlockerText, type StartBlocker } from '../../shared/start-blockers'
import { issueDescription, issuePriority, issueStatus, issueTitle } from '../issues/issue-schemas'
import type { IssueStore } from '../issues/issue-store'
import {
  chatViewAskRequest,
  chatViewNextRequest,
  chatViewReport,
  type ChatViews,
} from '../session/chat-views'

/**
 * The most a request may send: a new issue at the longest Hoot saves, even
 * with every character escaped in its JSON.
 */
const MAX_BODY_BYTES = 8 * 1024 * 1024

/** An issue's number in decimal digits, as hoot passes it on from the command line. */
const issueDigits = z.string().regex(/^\d{1,100}$/)

const newHootIssue = z.strictObject({
  title: issueTitle,
  description: issueDescription,
  status: issueStatus,
  priority: issuePriority,
  branch: z.string().max(1_000).optional(),
}) satisfies z.ZodType<NewHootIssue>

const sessionRequest = z.strictObject({
  issue: issueDigits,
  prompt: z.string().max(MAX_PROMPT_LENGTH).optional(),
}) satisfies z.ZodType<SessionRequest>

const hookEventReport = z.strictObject({
  event: z.enum(REPORTED_EVENTS),
  startedAt: z.number().finite(),
  subagent: z.boolean(),
  turn: z.string().min(1).nullable(),
  conversationId: z.string().min(1).nullable().optional(),
  source: z.string().min(1).nullable().optional(),
  reason: z.string().min(1).nullable().optional(),
  folder: z.string().min(1).nullable().optional(),
  provider: z.string().min(1).max(1_000).nullable().optional(),
  model: z.string().min(1).max(1_000).nullable().optional(),
  backgroundTasks: z.array(z.string().min(1).max(100)).max(100).nullable().optional(),
}) satisfies z.ZodType<HookEventReport>

/** The longest address of a page to open that is taken, in UTF-16 code units. */
const MAX_ADDRESS_LENGTH = 100_000

const browserOpenRequest = z.strictObject({
  url: z
    .string()
    .max(MAX_ADDRESS_LENGTH)
    .refine((url) => isLoopbackLink(url) || isHtmlFileLink(url)),
}) satisfies z.ZodType<BrowserOpenRequest>

/** What hoot's browser commands say while the user does not let agents use the browser. */
const BROWSER_OFF =
  "The user does not let agents use Hoot's browser: it is turned off in Hoot, in Settings › Browser."

/** What hoot says to a session Hoot does not run. */
const NOT_OPEN =
  'This session is not open in Hoot: it has been closed, or Hoot has started again since.'

/** The project a session runs for, or why there is none. */
export type SessionProject = { ok: true; project: Project } | { ok: false; message: string }

/** A session started for an issue: the root of the worktree it runs in; or why it did not start. */
export type StartedSession = { ok: true; worktreePath: string } | { ok: false; message: string }

/**
 * The page beside a session, which hoot's browser commands work with (see
 * `HootBrowserPage`), by the session's id.
 */
export interface HootBrowser {
  page(sessionId: string): Promise<BrowserPageAnswer>
  /**
   * Opens `url`, an http or https address of this computer or that of an
   * HTML file, beside the session without showing it, and settles once it has
   * loaded, or could not.
   */
  open(sessionId: string, url: string): Promise<BrowserPageAnswer>
  /** Reloads the page, and settles once it has loaded, or could not. */
  reload(sessionId: string): Promise<BrowserPageAnswer>
  /** Saves a picture of the page in the session's `.hoot/tmp/media`, once it has loaded. */
  screenshot(sessionId: string): Promise<BrowserScreenshotAnswer>
  /** What the page logged since it loaded: its errors and warnings, or with `all` every message. */
  console(sessionId: string, all: boolean): Promise<BrowserConsoleAnswer>
}

/** What becomes of the pictures and videos of the descriptions hoot reads and writes. */
export interface HootIssueMedia {
  /**
   * A description as the agent of the session with this id is given it:
   * with the paths of the pictures and videos Hoot keeps for it in place of
   * what refers to them (see `givenIssueMedia`).
   */
  given(sessionId: string, description: string): Promise<string>
  /**
   * A description an agent wrote, with what refers to each picture and
   * video Hoot keeps in place of the path of a copy it was given (see
   * `withMediaReferences`).
   */
  written(description: string): Promise<string>
}

export interface HootServerOptions {
  /** Where to listen: the path of a Unix domain socket, or on Windows of a named pipe. */
  address: string
  platform?: NodeJS.Platform
  /**
   * Settles once Hoot has taken in the sessions its background pty host
   * kept: until then, a session that runs there would seem unknown, so
   * requests wait for it.
   */
  ready?: Promise<unknown>
  /** Whether this Hoot runs a session with this id, whatever its project. */
  hasSession(sessionId: string): boolean
  /** The project of the session with this id, which hoot runs in. */
  sessionProject(sessionId: string): SessionProject
  issues: Pick<IssueStore, 'listInProject' | 'getInProject' | 'create'>
  /** The pictures and videos of the descriptions; without it, they are read and written as they are. */
  media?: HootIssueMedia
  /** Why work on an issue cannot be started now; none when it can. */
  startBlockers(issue: Issue): StartBlocker[]
  /**
   * Starts a session for an issue, without showing it, with `prompt` as its
   * first message when one is given; settles once it has started, or could
   * not.
   */
  startSession(issueId: number, prompt: string | null): Promise<StartedSession>
  /**
   * Called with each event of a hook of a session's Claude Code or Codex, or
   * of the plugin Hoot gives its OpenCode, that hoot reports.
   */
  hookEvent(sessionId: string, report: HookEventReport): void
  /** The pages beside the sessions; without it, hoot's browser commands are not known. */
  browser?: HootBrowser
  /** Whether the user lets agents use those pages; without it, they do. */
  agentsMayBrowse?(): boolean
  /** The chat views of the sessions; without it, none has one. */
  chatViews?: Pick<ChatViews, 'next' | 'report' | 'ask'>
}

type Reply = {
  status: number
  answer: HootAnswer<object> | HookEventAnswer | BrowserAnswer<object> | ChatViewAskAnswer
}

class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

function failure(status: number, message: string): Reply {
  return { status, answer: { ok: false, message } }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** What Hoot answers about the page beside a session: what was asked for, or why it could not be done now. */
function browserReply(answer: BrowserAnswer<object>): Reply {
  return { status: answer.ok ? 200 : 409, answer }
}

/** Reads a request's body as JSON. */
async function readJson(request: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new RequestError(413, 'The request is too large.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new RequestError(400, 'The request is not JSON.')
  }
}

/** What hoot says when the session's project has no issue with this number. */
function noSuchIssue(digits: string, project: HootProject): string {
  return `There is no issue #${digits} in this session's project, ${project.name}.`
}

/**
 * Answers hoot, run in a session this Hoot started: it reads the issues of the
 * session's project, creates issues in it, starts sessions for the issues,
 * and takes the events of the hooks Hoot adds to the sessions' Claude Code
 * and Codex and of the plugin it gives their OpenCode. It listens only where
 * the sessions' environment tells hoot to connect, through a Unix domain
 * socket that only the user can connect to, or on Windows a named pipe.
 */
export class HootServer {
  private readonly server = http.createServer(
    (request, response) => void this.respond(request, response),
  )
  /** Settles once the server listens, or could not. */
  private listening: Promise<void> | null = null

  constructor(private readonly options: HootServerOptions) {}

  /** Starts listening; rejects when it cannot. */
  start(): Promise<void> {
    this.listening ??= this.listen()
    return this.listening
  }

  private async listen(): Promise<void> {
    const { address } = this.options
    const unix = (this.options.platform ?? process.platform) !== 'win32'
    // A socket there is left from a Hoot that stopped without quitting: no
    // other Hoot keeps its data in the same user data directory.
    if (unix) fs.rmSync(address, { force: true })
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(address, () => {
        this.server.off('error', reject)
        resolve()
      })
    })
    // Only the user can connect to it, whatever folder it is in.
    if (unix) fs.chmodSync(address, 0o600)
  }

  /** Stops listening, once it has started to, and removes the socket. */
  async stop(): Promise<void> {
    if (this.listening === null) return
    try {
      await this.listening
    } catch {
      // It never listened.
      return
    }
    if (!this.server.listening) return
    const closed = new Promise<void>((resolve) => this.server.close(() => resolve()))
    this.server.closeAllConnections()
    await closed
  }

  /** The issue with this number, given in decimal digits, if it is in the project. */
  private issueOf(projectId: number, digits: string): Issue | null {
    // A number too large to be any issue's has none.
    const number = Number(digits)
    return Number.isSafeInteger(number) ? this.options.issues.getInProject(projectId, number) : null
  }

  /**
   * Issues as the agent of the session is given them: with the paths of
   * copies of their pictures and videos in place of what refers to them.
   */
  private async given(sessionId: string, issues: readonly Issue[]): Promise<Issue[]> {
    const { media } = this.options
    if (media === undefined) return [...issues]
    const given: Issue[] = []
    // One at a time: issues can have the same file, which one copy is made of.
    for (const issue of issues) {
      given.push({ ...issue, description: await media.given(sessionId, issue.description) })
    }
    return given
  }

  /** A description an agent wrote, with what refers to the pictures and videos Hoot keeps in place of their copies' paths. */
  private written(description: string): Promise<string> {
    return this.options.media?.written(description) ?? Promise.resolve(description)
  }

  private async respond(request: http.IncomingMessage, response: http.ServerResponse) {
    const closed = new AbortController()
    response.on('close', () => closed.abort())
    let reply: Reply
    try {
      reply = await this.handle(request, closed.signal)
    } catch (error) {
      if (error instanceof RequestError) reply = failure(error.status, error.message)
      else reply = failure(500, errorMessage(error))
    }
    const body = JSON.stringify(reply.answer)
    response.writeHead(reply.status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
    })
    response.end(body)
  }

  /** What a request is answered; `closed` tells that nobody waits for it any more. */
  private async handle(request: http.IncomingMessage, closed: AbortSignal): Promise<Reply> {
    await this.options.ready?.catch(() => {})
    const sessionId = request.headers[SESSION_HEADER]
    if (typeof sessionId !== 'string' || sessionId === '') {
      return failure(400, 'The request does not say which session it comes from.')
    }
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://hoot')
    // The hooks of a session's agent tell Hoot which conversation it is in,
    // whatever its project.
    if (pathname === '/hook-events' && request.method === 'POST') {
      if (!this.options.hasSession(sessionId)) return failure(404, 'No such session.')
      const parsed = hookEventReport.safeParse(await readJson(request))
      if (!parsed.success) return failure(400, 'Invalid hook event.')
      this.options.hookEvent(sessionId, parsed.data)
      const answer: HookEventAnswer = { ok: true }
      return { status: 200, answer }
    }
    // The pages beside a session need no project either.
    if (pathname === '/browser' || pathname.startsWith('/browser/')) {
      if (!this.options.hasSession(sessionId)) return failure(404, NOT_OPEN)
      if (this.options.agentsMayBrowse?.() === false) return failure(403, BROWSER_OFF)
      return this.browserRequest(sessionId, request, pathname, searchParams)
    }
    if (pathname.startsWith('/chat-view/') && request.method === 'POST') {
      if (!this.options.hasSession(sessionId)) return failure(404, NOT_OPEN)
      return this.chatViewRequest(sessionId, pathname, await readJson(request), closed)
    }
    const found = this.options.sessionProject(sessionId)
    if (!found.ok) return failure(404, found.message)
    const { id: projectId, name } = found.project
    const project: HootProject = { id: projectId, name }

    if (pathname === '/issues' && request.method === 'GET') {
      const answer: IssueListAnswer = {
        ok: true,
        project,
        issues: await this.given(sessionId, this.options.issues.listInProject(projectId)),
      }
      return { status: 200, answer }
    }

    const numbered = /^\/issues\/(\d+)$/.exec(pathname)
    if (numbered && request.method === 'GET') {
      const issue = this.issueOf(projectId, numbered[1]!)
      const answer: IssueAnswer = {
        ok: true,
        project,
        issue: issue === null ? null : (await this.given(sessionId, [issue]))[0]!,
      }
      return { status: 200, answer }
    }

    if (pathname === '/issues' && request.method === 'POST') {
      const parsed = newHootIssue.safeParse(await readJson(request))
      if (!parsed.success) return failure(400, 'Invalid issue.')
      const description = await this.written(parsed.data.description)
      return this.create(sessionId, project, { ...parsed.data, description })
    }

    if (pathname === '/sessions' && request.method === 'POST') {
      const parsed = sessionRequest.safeParse(await readJson(request))
      if (!parsed.success) return failure(400, 'Invalid session.')
      return this.startSession(projectId, project, parsed.data)
    }

    if (pathname === '/hook-events' && request.method === 'POST') {
      const parsed = hookEventReport.safeParse(await readJson(request))
      if (!parsed.success) return failure(400, 'Invalid hook event.')
      this.options.hookEvent(sessionId, parsed.data)
      const answer: HookEventAnswer = { ok: true }
      return { status: 200, answer }
    }

    return failure(404, 'Hoot does not know this request.')
  }

  /** Takes what the plugin of a session's chat view, and its hook that asks the user, tell and ask. */
  private async chatViewRequest(
    sessionId: string,
    pathname: string,
    body: unknown,
    closed: AbortSignal,
  ): Promise<Reply> {
    const { chatViews } = this.options
    if (chatViews === undefined) return failure(404, 'Hoot does not know this request.')
    switch (pathname) {
      case '/chat-view/next': {
        const parsed = chatViewNextRequest.safeParse(body)
        if (!parsed.success) return failure(400, 'Invalid request.')
        const next = await chatViews.next(sessionId, parsed.data, closed)
        return { status: 200, answer: { ok: true, ...next } }
      }
      case '/chat-view/events': {
        const parsed = chatViewReport.safeParse(body)
        if (!parsed.success) return failure(400, 'Invalid events.')
        const isTaken = await chatViews.report(sessionId, parsed.data)
        if (!isTaken) return failure(409, 'Not connected.')
        return { status: 200, answer: { ok: true } }
      }
      case '/chat-view/asks': {
        const parsed = chatViewAskRequest.safeParse(body)
        if (!parsed.success) return failure(400, 'Invalid request.')
        const decision = await chatViews.ask(sessionId, parsed.data, closed)
        return { status: 200, answer: { ok: true, decision } }
      }
      default:
        return failure(404, 'Hoot does not know this request.')
    }
  }

  /** Does what hoot's browser commands ask of the page beside a session. */
  private async browserRequest(
    sessionId: string,
    request: http.IncomingMessage,
    pathname: string,
    searchParams: URLSearchParams,
  ): Promise<Reply> {
    const { browser } = this.options
    if (browser === undefined) return failure(404, 'Hoot does not know this request.')
    switch (`${request.method} ${pathname}`) {
      case 'GET /browser':
        return browserReply(await browser.page(sessionId))
      case 'POST /browser/open': {
        const parsed = browserOpenRequest.safeParse(await readJson(request))
        if (!parsed.success) {
          return failure(400, 'Invalid address: give an http or https one of this computer.')
        }
        return browserReply(await browser.open(sessionId, new URL(parsed.data.url).href))
      }
      case 'POST /browser/reload':
        return browserReply(await browser.reload(sessionId))
      case 'POST /browser/screenshot':
        return browserReply(await browser.screenshot(sessionId))
      case 'GET /browser/console':
        return browserReply(await browser.console(sessionId, searchParams.get('all') === 'true'))
      default:
        return failure(404, 'Hoot does not know this request.')
    }
  }

  /** Creates an issue in the project. */
  private async create(
    sessionId: string,
    project: HootProject,
    request: NewHootIssue,
  ): Promise<Reply> {
    const branch = request.branch === undefined ? null : issueBranchOf(request.branch)
    if (request.branch !== undefined && branch === null) {
      return failure(
        400,
        `"${request.branch}" cannot be a branch: name it in English, such as fix/login-error.`,
      )
    }
    let issue: Issue | null
    try {
      // As the window creates it, whose title fields take the title on one line.
      issue = this.options.issues.create({
        projectId: project.id,
        ...request,
        title: oneLineTitle(request.title),
        branch,
      })
    } catch (error) {
      // Such as a title of nothing but whitespace.
      return failure(400, errorMessage(error))
    }
    if (issue === null) return failure(404, "The session's project is no longer in Hoot's list.")
    const [given] = await this.given(sessionId, [issue])
    const answer: CreatedIssueAnswer = { ok: true, project, issue: given! }
    return { status: 201, answer }
  }

  /**
   * Starts a session for an issue of the project, unless work on it cannot
   * be started now, and answers once it has started with the worktree it
   * runs in.
   */
  private async startSession(
    projectId: number,
    project: HootProject,
    request: SessionRequest,
  ): Promise<Reply> {
    const issue = this.issueOf(projectId, request.issue)
    if (issue === null) return failure(404, noSuchIssue(request.issue, project))
    const blockers = this.options.startBlockers(issue)
    if (blockers.length > 0) {
      return failure(
        409,
        [
          `Work on ${issueIdentifier(issue.id)} cannot be started now:`,
          ...blockers.map((blocker) => `- ${startBlockerText(blocker)}`),
        ].join('\n'),
      )
    }
    const started = await this.options.startSession(issue.id, request.prompt ?? null)
    if (!started.ok) return failure(409, started.message)
    const answer: SessionAnswer = { ok: true, project, worktreePath: started.worktreePath }
    return { status: 201, answer }
  }
}
