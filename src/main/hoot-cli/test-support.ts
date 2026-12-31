import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { HookEventReport, HootBrowserPage } from '../../shared/hoot-cli'
import type { ToolsState } from '../../shared/ipc'
import type { Issue } from '../../shared/issues'
import { startBlockers } from '../../shared/start-blockers'
import { databaseFile } from '../database/database'
import { openTestDatabase } from '../database/test-support'
import { IssueStore } from '../issues/issue-store'
import { ProjectStore } from '../projects/project-store'
import { ChatViews, type ChatViewsOptions } from '../session/chat-views'
import { removeTestFolder } from '../test-support'
import {
  HootServer,
  type HootBrowser,
  type HootIssueMedia,
  type StartedSession,
} from './hoot-server'

/** The tools state once a detection has found Claude Code. */
export const CLAUDE_FOUND: ToolsState = {
  detecting: false,
  tools: [
    { id: 'claude', available: true, path: '/bin/claude', version: '2.1.331' },
    { id: 'shell', available: true, path: '/bin/zsh', version: null },
  ],
  error: null,
}

/** The page the test Hoot's sessions have beside them, unless `setBrowser` says otherwise. */
export const TEST_PAGE: HootBrowserPage = {
  url: 'http://localhost:5173/',
  title: 'Gamma',
  loading: false,
  failure: null,
  status: null,
}

/**
 * The pages beside the test Hoot's sessions, by default each `TEST_PAGE`,
 * which a page opened replaces; a picture of one is a file of the
 * session's that is never written, and none logged anything.
 */
function testBrowser(): HootBrowser {
  return {
    page: async () => ({ ok: true, page: TEST_PAGE }),
    open: async (_sessionId, url) => ({ ok: true, page: { ...TEST_PAGE, url } }),
    reload: async () => ({ ok: true, page: TEST_PAGE }),
    screenshot: async (sessionId) => ({
      ok: true,
      path: `/work/${sessionId}/.hoot/tmp/media/browser-1.png`,
    }),
    console: async () => ({ ok: true, messages: [], earlier: 0 }),
  }
}

/**
 * A Hoot for hoot to talk to in tests: its database in a temporary folder,
 * with the projects `gamma` and `hotel`, a session in each, and the server
 * that answers hoot, listening on a socket in the same folder (see
 * `socketIn`). Sessions it is asked for are started as `setStartSession`
 * says, by default in the worktree `/worktrees/<project>/iss-<n>`.
 * Descriptions are read and written as they are, unless `setMedia` says
 * otherwise, and the pages beside the sessions are those of `testBrowser`,
 * unless `setBrowser` says otherwise, which agents may use until
 * `setAgentsMayBrowse` says they may not. Its chat views are Hoot's own, with
 * no terminals, and `tell` for the window.
 */
export async function startTestHoot(tell: ChatViewsOptions['tell'] = () => {}) {
  const directory = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-cli-')))
  const db: DatabaseSync = openTestDatabase(databaseFile(directory))
  let clock = Date.UTC(2026, 9, 12, 6, 3)
  const projects = new ProjectStore(db)
  const issues = new IssueStore(db, () => clock)
  let tools: ToolsState = CLAUDE_FOUND
  /** The sessions asked for, in order: the issue and the first message given, if any. */
  const startedSessions: Array<{ issueId: number; prompt: string | null }> = []
  let startSession = async (issueId: number): Promise<StartedSession> => {
    const issue = issues.get(issueId)!
    const project = projects.list().find((candidate) => candidate.id === issue.projectId)!
    return { ok: true, worktreePath: `/worktrees/${project.name}/iss-${issueId}` }
  }
  const gamma = projects.add('/work/gamma').project
  const hotel = projects.add('/work/hotel').project
  /** The project root of each session Hoot knows, by the session's id. */
  const sessions = new Map([
    ['gamma-session', gamma.root],
    ['hotel-session', hotel.root],
  ])
  let media: HootIssueMedia = {
    given: async (_sessionId, description) => description,
    written: async (description) => description,
  }
  const created: Issue[] = []
  issues.on('issues-changed', ({ changed }) => created.push(...changed))
  /** The events of hooks reported, in order, with the session each came from. */
  const hookEvents: Array<{ sessionId: string } & HookEventReport> = []
  let browser = testBrowser()
  let agentsMayBrowse = true
  /** What was asked of the pages beside the sessions, in order, with the session each came from. */
  const browserCalls: Array<{ call: keyof HootBrowser; sessionId: string; args: unknown[] }> = []
  const call = (name: keyof HootBrowser, sessionId: string, ...args: unknown[]) =>
    browserCalls.push({ call: name, sessionId, args })
  /** What was typed into the terminals of the sessions, in order. */
  const written: string[] = []
  const chatViews = new ChatViews({
    write: (_sessionId, data) => written.push(data),
    typed: () => {},
    tell,
    transcriptOf: () => null,
  })
  const socket = socketIn(directory, 'hoot.sock')
  const server = new HootServer({
    address: socket,
    hasSession: (sessionId) => sessions.has(sessionId),
    sessionProject: (sessionId) => {
      const root = sessions.get(sessionId)
      const project = root === undefined ? undefined : projects.find(root)
      return project ? { ok: true, project } : { ok: false, message: 'No such session.' }
    },
    issues,
    media: {
      given: (sessionId, description) => media.given(sessionId, description),
      written: (description) => media.written(description),
    },
    startBlockers: (issue) => startBlockers(tools, issue),
    startSession: (issueId, prompt) => {
      startedSessions.push({ issueId, prompt })
      return startSession(issueId)
    },
    hookEvent: (sessionId, report) => hookEvents.push({ sessionId, ...report }),
    browser: {
      page: (sessionId) => {
        call('page', sessionId)
        return browser.page(sessionId)
      },
      open: (sessionId, url) => {
        call('open', sessionId, url)
        return browser.open(sessionId, url)
      },
      reload: (sessionId) => {
        call('reload', sessionId)
        return browser.reload(sessionId)
      },
      screenshot: (sessionId) => {
        call('screenshot', sessionId)
        return browser.screenshot(sessionId)
      },
      console: (sessionId, all) => {
        call('console', sessionId, all)
        return browser.console(sessionId, all)
      },
    },
    agentsMayBrowse: () => agentsMayBrowse,
    chatViews,
  })
  await server.start()
  return {
    directory,
    socket,
    server,
    projects,
    issues,
    gamma,
    hotel,
    sessions,
    chatViews,
    written,
    /** The sessions hoot asked for, in order. */
    startedSessions,
    /** Sets what Hoot knows of the tools from now on. */
    setTools(state: ToolsState) {
      tools = state
    },
    /** Sets how the sessions hoot asks for start from now on. */
    setStartSession(start: (issueId: number) => Promise<StartedSession>) {
      startSession = start
    },
    /** Sets what the descriptions hoot reads and writes become from now on. */
    setMedia(next: HootIssueMedia) {
      media = next
    },
    /** The issues the store said were created or changed, in order, once they were saved. */
    created,
    /** The events of hooks the server was told of, in order. */
    hookEvents,
    /** What was asked of the pages beside the sessions, in order. */
    browserCalls,
    /** Sets what the pages beside the sessions answer from now on, in place of the defaults. */
    setBrowser(next: Partial<HootBrowser>) {
      browser = { ...testBrowser(), ...next }
    },
    /** Sets whether agents may use those pages from now on. */
    setAgentsMayBrowse(may: boolean) {
      agentsMayBrowse = may
    },
    /** Sets the time the issues record from now on, in milliseconds since the Unix epoch. */
    setClock(time: number) {
      clock = time
    },
    async stop() {
      for (const sessionId of sessions.keys()) chatViews.forget(sessionId)
      await server.stop()
      db.close()
      await removeTestFolder(directory)
    },
  }
}

export type TestHoot = Awaited<ReturnType<typeof startTestHoot>>

/**
 * Where a server of the tests listens: the socket `name` in `directory`; on
 * Windows, where Hoot listens on a named pipe, which is no file, a pipe named
 * after both.
 */
export function socketIn(directory: string, name: string): string {
  if (process.platform !== 'win32') return path.join(directory, name)
  return `\\\\.\\pipe\\${path.basename(directory)}-${name}`
}

/**
 * Leaves a socket at a path as a Hoot that stopped without quitting leaves
 * it: a process listened on it, and was killed. Only outside Windows: a named
 * pipe goes with the last process that listens on it.
 */
export async function leaveSocket(socket: string): Promise<void> {
  const listener = spawn(
    process.execPath,
    [
      '-e',
      'require("node:net").createServer().listen(process.argv[1], () => console.log("ready"))',
      socket,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  await once(listener.stdout, 'data')
  listener.kill('SIGKILL')
  await once(listener, 'exit')
}
