import { sessionState, type SessionState } from '../../../src/renderer/lib/session-state'
import { messages, type Messages } from '../../../src/shared/i18n/messages'
import { sessionName } from '../../../src/shared/session'
import type { ToolId } from '../../../src/shared/tools'
import { worktreeTitle } from '../../../src/shared/worktrees'
import type { Chat, RemoteProject, SavedSession, Worktree } from '../remote/host'
import type { ComputerView, SessionView } from './store'

/**
 * What the phone's screens show of a computer, worked out from what it
 * listed, as the desktop's sidebar shows its projects.
 */

/** The state of a session's light; offline while its computer is not connected. */
export function stateOf(view: ComputerView, session: SessionView): SessionState {
  return sessionState({
    ...session.signals,
    toolId: session.info.toolId,
    status: session.info.status,
    exit: session.info.exit,
    offline: view.link !== 'connected',
  })
}

/** The name a session shows: its saved session's or its chat's, when it has one. */
export function nameOf(view: ComputerView, session: SessionView): string {
  const { info } = session
  const record =
    info.savedSessionId !== null
      ? view.savedSessions.find((saved) => saved.id === info.savedSessionId)
      : info.chatId !== null
        ? view.chats.find((chat) => chat.id === info.chatId)
        : undefined
  if (record !== undefined) return sessionName(record)
  return sessionName({
    toolId: info.toolId,
    title: session.signals.title,
    program: info.program,
    customName: session.customName,
  })
}

/** What a row opens: a session that runs or ended, a saved session, or a chat. */
export type RowTarget =
  | { kind: 'session'; id: string }
  | { kind: 'saved'; id: string }
  | { kind: 'chat'; id: string }

export interface ListRow {
  key: string
  name: string
  toolId: ToolId
  /** The light of its session, while it has one. */
  state: SessionState | null
  target: RowTarget
}

/**
 * Where sessions run in a project: its own folder, whose row is the
 * project's, or one of its worktrees.
 */
export interface Place {
  key: string
  root: string
  /** The worktree's path; `null` for the project's own folder. */
  path: string | null
  /** The project's name, or the worktree's. */
  name: string
  /** The branch checked out there, or the abbreviated commit while it is on none; empty when unknown. */
  branch: string
  missing: boolean
}

export interface ProjectPlaces {
  project: RemoteProject
  /** Its own folder, then its worktrees. */
  places: Place[]
}

function folderName(path: string): string {
  return path.split(/[\\/]/).findLast((part) => part !== '') ?? path
}

/**
 * The name a worktree of a project goes by (see `worktreeTitle`): for one
 * of an issue, the issue's title as the computer listed it, while the issue
 * is the project's.
 */
function titleOf(
  view: ComputerView,
  project: RemoteProject | undefined,
  worktree: Worktree,
): string {
  return worktreeTitle(worktree, (issueId) => {
    const issue = view.issues?.find((candidate) => candidate.id === issueId)
    return issue !== undefined && project !== undefined && issue.projectId === project.id
      ? issue.title
      : null
  })
}

/**
 * A computer's projects, each with its own folder and then its worktrees,
 * newest first, as Git lists them, and those Git no longer lists that
 * sessions run in.
 */
export function projectPlaces(view: ComputerView): ProjectPlaces[] {
  const sessions = Object.values(view.sessions)
  return (view.projects ?? []).map((project) => {
    const listed: Worktree[] = view.worktrees[project.root] ?? []
    const paths = new Set(listed.map((worktree) => worktree.path))
    const gone = [
      ...new Set(
        sessions
          .filter(
            (session) =>
              session.info.chatId === null &&
              session.info.projectRoot === project.root &&
              session.info.worktreePath !== null &&
              !paths.has(session.info.worktreePath),
          )
          .map((session) => session.info.worktreePath!),
      ),
    ].map((path): Worktree => ({
      path,
      branch: null,
      displayName: folderName(path),
      name: null,
      issueId: null,
      createdAt: 0,
      missing: true,
    }))
    const worktrees = [...listed, ...gone].toSorted(
      (a, b) => b.createdAt - a.createdAt || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    )
    const folder = view.projectFolders[project.root]
    return {
      project,
      places: [
        {
          key: `${project.root}:`,
          root: project.root,
          path: null,
          name: project.name,
          branch: folder?.displayName ?? '',
          missing: folder?.missing === true,
        },
        ...worktrees.map((worktree) => ({
          key: `${project.root}:${worktree.path}`,
          root: project.root,
          path: worktree.path,
          name: titleOf(view, project, worktree),
          branch: worktree.displayName,
          missing: worktree.missing,
        })),
      ],
    }
  })
}

/** The place a session runs in, unless it is a chat's. */
export function placeOf(view: ComputerView, session: SessionView): Place | undefined {
  const { info } = session
  if (info.chatId !== null) return undefined
  return projectPlaces(view)
    .find(({ project }) => project.root === info.projectRoot)
    ?.places.find((place) => place.path === info.worktreePath)
}

/** The sessions open in a place, its agents' and its Terminal sessions, in the order they started. */
export function openSessionsIn(view: ComputerView, place: Place): SessionView[] {
  return Object.values(view.sessions)
    .filter(
      (session) =>
        session.info.chatId === null &&
        session.info.projectRoot === place.root &&
        session.info.worktreePath === place.path,
    )
    .toSorted((a, b) => a.createdAt - b.createdAt)
}

/** The saved sessions of a place that are not open, the one opened last first. */
export function closedSessionsIn(view: ComputerView, place: Place): SavedSession[] {
  const sessions = Object.values(view.sessions)
  return view.savedSessions
    .filter(
      (saved) =>
        saved.projectRoot === place.root &&
        saved.worktreePath === place.path &&
        !sessions.some((session) => session.info.savedSessionId === saved.id),
    )
    .toSorted((a, b) => b.lastOpenedAt - a.lastOpenedAt)
}

/** How soon a tap on a place opens an open session in each state: those that need the user first. */
const PRESSING: Partial<Record<SessionState, number>> = {
  waiting: 0,
  error: 1,
  'ended-unexpectedly': 1,
  done: 2,
  working: 3,
  starting: 3,
}

/** Whether a session is a Terminal session, `1`, which a tap on a place opens after an agent's. */
function isShell(session: SessionView): number {
  return Number(session.info.toolId === 'shell')
}

/**
 * The open session a tap on a place opens: the most pressing one, an
 * agent's before a Terminal session, the one started last first.
 */
export function mostPressing(view: ComputerView, sessions: SessionView[]): SessionView | undefined {
  const rank = (session: SessionView) => PRESSING[stateOf(view, session)] ?? 4
  return sessions.toSorted(
    (a, b) => rank(a) - rank(b) || isShell(a) - isShell(b) || b.createdAt - a.createdAt,
  )[0]
}

/**
 * The states of a session that waits on the user, by how soon Needs you
 * lists it: waiting for an answer, stopped by an error or ended
 * unexpectedly, and done while it was not viewed.
 */
const NEEDING: Partial<Record<SessionState, number>> = {
  waiting: 0,
  error: 1,
  'ended-unexpectedly': 1,
  done: 2,
}

/** The sessions that wait on the user, of any project or chat, the newest first among each state. */
export function needingYou(view: ComputerView): SessionView[] {
  return Object.values(view.sessions)
    .map((session) => ({ session, rank: NEEDING[stateOf(view, session)] }))
    .filter((entry): entry is { session: SessionView; rank: number } => entry.rank !== undefined)
    .toSorted((a, b) => a.rank - b.rank || b.session.createdAt - a.session.createdAt)
    .map(({ session }) => session)
}

/** Where a session runs, as Needs you says it: its project, and after it its worktree; or Chat. */
export function whereOf(
  view: ComputerView,
  session: SessionView,
  { phone }: Messages = messages(),
): string {
  const { info } = session
  if (info.chatId !== null) return phone.chat
  const project = view.projects?.find((candidate) => candidate.root === info.projectRoot)
  const projectName = project?.name ?? folderName(info.projectRoot)
  if (info.worktreePath === null) return projectName
  const worktree = view.worktrees[info.projectRoot]?.find(
    (candidate) => candidate.path === info.worktreePath,
  )
  return `${projectName} › ${worktree === undefined ? folderName(info.worktreePath) : titleOf(view, project, worktree)}`
}

/** The session of a saved session or a chat, the one that runs first. */
function sessionOf(
  sessions: SessionView[],
  match: (session: SessionView) => boolean,
): SessionView | undefined {
  const of = sessions.filter(match)
  return of.find((session) => session.info.status === 'running') ?? of[0]
}

/** A computer's chats, each with the light of its session, while it has one. */
export function chatRows(view: ComputerView): ListRow[] {
  const sessions = Object.values(view.sessions)
  return view.chats.map((chat: Chat) => {
    const session = sessionOf(sessions, (candidate) => candidate.info.chatId === chat.id)
    return {
      key: `chat-${chat.id}`,
      name: sessionName(chat),
      toolId: chat.toolId,
      state: session === undefined ? null : stateOf(view, session),
      target: { kind: 'chat', id: chat.id },
    }
  })
}
