import { z } from 'zod'
import { REPORTED_EVENTS, type HookEventReport } from '../../../src/shared/hoot-cli'
import type {
  ChatActivity,
  ChatIssueText,
  ChatOutcome,
  ChatTurn,
} from '../../../src/shared/issue-chat'
import {
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  type Issue,
  type NewIssue,
} from '../../../src/shared/issues'
import { isBareHost, parseRelayAddress } from '../../../src/shared/remote'
import { CODING_TOOL_IDS, TOOL_IDS } from '../../../src/shared/tools'
import type { QueuedIssue } from '../../../src/shared/work-queue'
import { cleanName } from './protocol'

/**
 * What a computer tells the phone of itself, as the phone takes it: what it
 * does not know is left out, and a path is one of the computer's, never
 * longer than a path can be (see the desktop's `remote-protocol.ts`, which
 * checks the same for a computer). Only what the phone shows is read.
 */

/** The most of each kind of thing a computer lists, beyond which it is taken for broken. */
const MAX_LISTED = 10_000

const id = z.string().min(1).max(100)
const text = z.string().max(100_000)
const count = z.number().int().nonnegative()
const time = z.number().finite()

/** Whether a path is whole, as on macOS and Linux, or on Windows. */
function isAbsolutePath(value: string): boolean {
  return value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\')
}

/** A path as the computer has it. */
const hostPath = z.string().min(1).max(4_096).refine(isAbsolutePath)

export const welcomeVersion = z.object({ type: z.literal('welcome'), protocol: z.number() })

export const welcomeMessage = welcomeVersion.extend({
  name: z.string().max(1_000).transform(cleanName),
  /**
   * The addresses the computer has now, without the port, which the phone
   * keeps to find it on another network the two share: none from a Hoot
   * before it said them.
   */
  addresses: z.array(z.string().refine(isBareHost)).max(32).optional(),
  /**
   * The relay it is reached through from other networks now, which the phone
   * keeps too: `null` when it has none, and nothing from a Hoot before it
   * said so.
   */
  relay: z
    .string()
    .max(300)
    .transform((address) => parseRelayAddress(address))
    .nullable()
    .optional(),
  /** The computer's system, as a `process.platform` value. */
  platform: z.string().max(32),
  /** The pseudo terminal sessions run in on the computer, if it is Windows. */
  windowsPty: z
    .object({ backend: z.literal('conpty'), buildNumber: z.number().int().nonnegative() })
    .nullable(),
})

export type Welcome = z.infer<typeof welcomeMessage>

export const refusedMessage = z.object({
  type: z.literal('refused'),
  reason: z.enum(['unpaired', 'incompatible']),
  protocol: z.number(),
})

/** A project of the computer's. */
export const remoteProject = z.object({
  id: z.number(),
  root: z.string().max(4_096),
  name: z.string().max(1_000),
})

export type RemoteProject = z.infer<typeof remoteProject>

export const remoteProjects = z.array(remoteProject).max(1_000)

const sessionExit = z.object({
  code: z.number().int().nullable(),
  signal: z.string().max(100).nullable(),
  abnormal: z.boolean(),
})

export type SessionExit = z.infer<typeof sessionExit>

/** A session that runs on the computer, or ended there and is kept for reading. */
export const hostSession = z
  .object({
    id,
    projectRoot: hostPath,
    worktreePath: hostPath.nullable(),
    // The chat of one of a computer that still has chats, which is left out here.
    chatId: z.null().optional(),
    savedSessionId: id.nullable(),
    toolId: z.enum(TOOL_IDS),
    providerId: z.string().max(1_000).nullable(),
    issueId: z.number().int().positive().nullable(),
    status: z.enum(['running', 'exited']),
    exit: sessionExit.nullable(),
    program: z.string().max(1_000).nullable(),
  })
  .transform(({ chatId: _chatId, ...session }) => session)

export type HostSession = z.infer<typeof hostSession>

/** A session of a project kept to continue: its agent's conversation, in a worktree or not. */
export const hostSavedSession = z.object({
  id,
  toolId: z.enum(CODING_TOOL_IDS),
  folder: hostPath,
  conversationId: z.string().max(1_000).nullable(),
  title: text,
  customName: text.nullable(),
  hasMessages: z.boolean(),
  createdAt: time,
  lastOpenedAt: time,
  providerId: z.string().max(1_000).nullable(),
  model: z.string().max(1_000).nullable(),
  effort: z.string().max(100).nullable().default(null),
  agentId: z.string().max(1_000).nullable(),
  projectRoot: hostPath,
  worktreePath: hostPath.nullable(),
})

export type SavedSession = z.infer<typeof hostSavedSession>

export const hostWorktree = z.object({
  path: hostPath,
  branch: z.string().max(1_000).nullable(),
  displayName: z.string().max(1_000),
  name: z.string().max(1_000).nullable(),
  // The issue it was made for; none from a computer of a version before Hoot recorded it.
  issueId: z.number().int().positive().nullable().default(null),
  createdAt: time,
  missing: z.boolean(),
})

export type Worktree = z.infer<typeof hostWorktree>

export const hostProjectFolder = z.object({
  missing: z.boolean(),
  branch: z.string().max(1_000).nullable(),
  displayName: z.string().max(1_000),
})

export type ProjectFolder = z.infer<typeof hostProjectFolder>

/** An agent a session on the computer starts with, as its menus list them. */
export const hostAgent = z.object({
  id,
  harness: z.enum(CODING_TOOL_IDS),
  name: z.string().max(1_000),
  // Absent from a computer that does not title its agents with their model yet.
  model: z.string().max(1_000).nullable().default(null),
  effort: z.string().max(200).nullable().default(null),
  isDefault: z.boolean(),
})

export type Agent = z.infer<typeof hostAgent>

/** An agent's title, as the desktop writes it: the model it runs and its effort level, else its name. */
export function agentTitle(agent: Pick<Agent, 'name' | 'model' | 'effort'>): string {
  if (agent.model === null) return agent.name
  return agent.effort === null ? agent.model : `${agent.model} · ${agent.effort}`
}

/** A list the computer sends, each of whose items is checked on its own. */
export const hostList = z.array(z.unknown()).max(MAX_LISTED)

/** What the computer sends by the root of each of its projects. */
export const hostByRoot = z
  .record(z.string(), z.unknown())
  .refine((roots) => Object.keys(roots).length <= 1_000)

/** What the computer lists of itself once it welcomed the phone (see the desktop's `HostState`). */
export const hostState = z.object({
  sessions: hostList,
  savedSessions: hostList,
  worktrees: hostByRoot,
  projectFolders: hostByRoot,
  agents: z.array(z.unknown()).max(1_000).nullable(),
})

const terminalDimension = z.number().int().positive().max(9_999)

export const terminalSize = z.object({ cols: terminalDimension, rows: terminalDimension })

/** What a hook of a session's agent reported (see the desktop's `HookEventReport`). */
export const hostHookEvent = z.object({
  event: z.enum(REPORTED_EVENTS),
  startedAt: time,
  subagent: z.boolean(),
  turn: z.string().min(1).max(1_000).nullable(),
  conversationId: z.string().min(1).max(1_000).nullable().optional(),
  source: z.string().min(1).max(1_000).nullable().optional(),
  reason: z.string().min(1).max(1_000).nullable().optional(),
  provider: z.string().min(1).max(1_000).nullable().optional(),
  model: z.string().min(1).max(1_000).nullable().optional(),
  backgroundTasks: z.array(z.string().min(1).max(100)).max(100).nullable().optional(),
}) satisfies z.ZodType<HookEventReport>

const programStatusRecord = z.object({
  id: z.string().max(1_000).nullable(),
  state: z.enum(['idle', 'working', 'blocked', 'done', 'error']),
})

/** What the computer's terminal of a session holds: its screen and what it knows of it. */
export const hostSnapshot = z.object({
  snapshot: z.string(),
  tail: z.string(),
  cols: terminalDimension,
  rows: terminalDimension,
  title: text,
  seq: count,
  programStatus: z
    .object({
      records: z.array(programStatusRecord).max(1_000),
      shell: z.string().max(1_000).nullable(),
    })
    .optional(),
  unread: z.boolean().optional(),
  customName: text.nullable(),
  createdAt: time,
  hookEvents: z.array(hostHookEvent).max(1_000).optional(),
})

export type Snapshot = z.infer<typeof hostSnapshot>

/** Why the computer did not do something, as it says it. */
const failure = z.object({ ok: z.literal(false), message: text })

const rowId = z.number().int().positive()
const issuePriority = z.literal(ISSUE_PRIORITIES)

/** An issue of the computer's, by its id there. */
export const hostIssue = z.object({
  id: rowId,
  projectId: rowId.nullable(),
  title: text,
  description: text,
  status: z.enum(ISSUE_STATUSES),
  priority: issuePriority,
  createdAt: time,
  completedAt: time.nullable(),
  // None from a computer of a version before issues had branches.
  branch: z.string().max(1_000).nullable().default(null),
}) satisfies z.ZodType<Issue>

/** An issue in the Tasks page's queue, waiting for the agent it was added for. */
export const hostQueued = z.object({
  issueId: rowId,
  agent: z.object({
    id,
    name: z.string().max(1_000),
    harness: z.enum(CODING_TOOL_IDS),
    providerId: z.string().max(1_000),
  }),
  queuedAt: time,
}) satisfies z.ZodType<QueuedIssue>

export const hostIssueResult = z.union([
  z.object({ ok: z.literal(true), issue: hostIssue }),
  failure,
])

export const hostQueueResult = z.union([z.object({ ok: z.literal(true) }), failure])

/** An issue sent to an agent: in a new worktree there, a saved session sent the issue first. */
export const hostSendIssueResult = z.union([
  z.object({
    ok: z.literal(true),
    path: hostPath,
    branch: z.string().max(1_000),
    session: hostSavedSession,
    warning: text.nullable(),
  }),
  failure,
])

/** An issue as the agent that writes issues wrote it. */
const chatIssueText = z.object({
  title: text,
  projectId: rowId.nullable(),
  priority: issuePriority,
  branch: z.string().max(1_000).nullable(),
  description: text,
}) satisfies z.ZodType<ChatIssueText>

/** What the agent that writes issues made of a turn. */
export const hostChatResult = z.union([
  z.object({
    ok: z.literal(true),
    value: z.union([
      z.object({ kind: z.literal('issue'), issue: chatIssueText }),
      z.object({ kind: z.literal('reply'), text }),
      z.object({ kind: z.literal('stopped') }),
    ]) satisfies z.ZodType<ChatOutcome>,
  }),
  failure,
])

/** What the agent that writes issues is doing. */
export const hostChatActivity = z.union([
  z.object({ kind: z.literal('thinking') }),
  z.object({ kind: z.literal('tool'), tool: text, target: text }),
  z.object({ kind: z.literal('writing') }),
  z.object({ kind: z.literal('retrying'), message: text }),
]) satisfies z.ZodType<ChatActivity>

export const hostStartResult = z.union([
  z.object({ ok: z.literal(true), session: hostSession }),
  failure,
])

export const hostCreateSavedResult = z.union([
  z.object({ ok: z.literal(true), session: hostSavedSession }),
  failure,
])

/** A session to start on the computer, as its window starts one (see the desktop's `StartSessionRequest`). */
export interface StartSessionRequest {
  id: string
  projectRoot: string
  worktreePath: string | null
  savedSessionId: string | null
  toolId: string
  agentId: string | null
  issueId: null
  cols: number
  rows: number
}

/**
 * What the phone calls on the computer, of what a paired computer may (see
 * the desktop's `HostFunctions`). What the computer answers is checked with
 * the schemas above, so the answers are left `unknown` here.
 */
export interface HostFunctions {
  ping(): true
  getSessionSnapshot(id: string): unknown
  startSession(request: StartSessionRequest): unknown
  closeSession(id: string): unknown
  writeSession(id: string, data: string, binary: boolean): void
  resizeSession(id: string, cols: number, rows: number): void
  leaveSession(id: string): void
  leaveSessions(): void
  renameSession(id: string, name: string | null): void
  createSavedSession(root: string, worktreePath: string | null, agentId: string): unknown
  windowFocused(): void
  createIssue(issue: NewIssue): unknown
  sendIssueToAgent(root: string, issueId: number, agentId: string): unknown
  enqueueIssue(issueId: number, agentId: string): unknown
  dequeueIssue(issueId: number): unknown
  setQueuedAgent(issueId: number, agentId: string): unknown
  sendIssueChat(turn: ChatTurn): unknown
  stopIssueChat(conversation: string): void
  forgetIssueChat(conversation: string): void
}

/**
 * What the computer tells the phone, in order (see the desktop's
 * `ClientFunctions`): the arguments may be anything, and are checked.
 */
export interface ClientFunctions {
  projectsChanged(projects: unknown): void
  listed(state: unknown): void
  sessionData(id: unknown, data: unknown, seq: unknown): void
  sessionUpdated(session: unknown): void
  sessionHookEvent(id: unknown, report: unknown): void
  sessionsAdded(sessions: unknown): void
  sessionClosed(id: unknown): void
  sessionRenamed(id: unknown, name: unknown): void
  sessionResized(id: unknown, cols: unknown, rows: unknown): void
  savedSessionsChanged(sessions: unknown): void
  archivedChanged(sessions: unknown): void
  worktreesChanged(root: unknown, worktrees: unknown): void
  worktreesRemoved(root: unknown, paths: unknown): void
  projectFolderChanged(root: unknown, folder: unknown): void
  agentsChanged(agents: unknown): void
  filesChanged(folder: unknown, entry: unknown): void
  issuesListing(issues: unknown): void
  issuesListed(): void
  issuesChanged(issues: unknown): void
  issuesDeleted(ids: unknown): void
  routinesListing(routines: unknown): void
  routinesListed(): void
  queueChanged(queued: unknown): void
  issueChatActivity(conversation: unknown, activity: unknown): void
}

/** The items of a list the computer sent that are what they should be. */
export function readable<T>(schema: z.ZodType<T>, items: readonly unknown[]): T[] {
  return items.flatMap((item) => {
    const parsed = schema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

/** What the computer sent by the root of each of its projects, where the root is a path. */
export function byRoot(value: Record<string, unknown>): [root: string, value: unknown][] {
  return Object.entries(value).filter(([root]) => hostPath.safeParse(root).success)
}
