import { sessionState, type SessionState } from '../../../src/renderer/lib/session-state'
import { sessionName } from '../../../src/shared/session'
import type { Chat, RemoteProject, SavedSession, Worktree } from '../remote/host'
import type { ComputerView, SessionView } from './store'

/**
 * What the phone's screens show of a computer, worked out from what it
 * listed, as the desktop's sidebar shows another computer's projects.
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
  /** The light of its session, while it has one. */
  state: SessionState | null
  target: RowTarget
}

/** A project's own folder, or one of its worktrees, with its sessions. */
export interface FolderGroup {
  key: string
  /** The worktree's name; `null` for the project's own folder. */
  name: string | null
  worktreePath: string | null
  missing: boolean
  rows: ListRow[]
}

export interface ProjectSection {
  project: RemoteProject
  groups: FolderGroup[]
}

function folderName(path: string): string {
  return path.split(/[\\/]/).findLast((part) => part !== '') ?? path
}

/** The session of a saved session or a chat, the one that runs first. */
function sessionOf(
  sessions: SessionView[],
  match: (session: SessionView) => boolean,
): SessionView | undefined {
  const of = sessions.filter(match)
  return of.find((session) => session.info.status === 'running') ?? of[0]
}

function folderRows(
  view: ComputerView,
  sessions: SessionView[],
  root: string,
  worktreePath: string | null,
): ListRow[] {
  const saved = view.savedSessions.filter(
    (candidate) => candidate.projectRoot === root && candidate.worktreePath === worktreePath,
  )
  const savedRows = saved.map((record: SavedSession) => {
    const session = sessionOf(sessions, (candidate) => candidate.info.savedSessionId === record.id)
    return {
      at: record.createdAt,
      row: {
        key: `saved-${record.id}`,
        name: sessionName(record),
        state: session === undefined ? null : stateOf(view, session),
        target: { kind: 'saved', id: record.id } as const,
      },
    }
  })
  const sessionRows = sessions
    .filter(
      (session) =>
        session.info.chatId === null &&
        session.info.savedSessionId === null &&
        session.info.projectRoot === root &&
        session.info.worktreePath === worktreePath,
    )
    .map((session) => ({
      at: session.createdAt,
      row: {
        key: session.info.id,
        name: nameOf(view, session),
        state: stateOf(view, session),
        target: { kind: 'session', id: session.info.id } as const,
      },
    }))
  return [...savedRows, ...sessionRows].toSorted((a, b) => a.at - b.at).map(({ row }) => row)
}

/**
 * A computer's projects, each with its own folder and then its worktrees,
 * newest first, as Git lists them, and those Git no longer lists that
 * sessions run in.
 */
export function projectSections(view: ComputerView): ProjectSection[] {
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
    ].map((path) => ({ path, displayName: folderName(path), createdAt: 0, missing: true }))
    const worktrees = [...listed, ...gone].toSorted(
      (a, b) => b.createdAt - a.createdAt || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    )
    return {
      project,
      groups: [
        {
          key: `${project.root}:`,
          name: null,
          worktreePath: null,
          missing: view.projectFolders[project.root]?.missing === true,
          rows: folderRows(view, sessions, project.root, null),
        },
        ...worktrees.map((worktree) => ({
          key: `${project.root}:${worktree.path}`,
          name: worktree.displayName,
          worktreePath: worktree.path,
          missing: worktree.missing,
          rows: folderRows(view, sessions, project.root, worktree.path),
        })),
      ],
    }
  })
}

/** A computer's chats, each with the light of its session, while it has one. */
export function chatRows(view: ComputerView): ListRow[] {
  const sessions = Object.values(view.sessions)
  return view.chats.map((chat: Chat) => {
    const session = sessionOf(sessions, (candidate) => candidate.info.chatId === chat.id)
    return {
      key: `chat-${chat.id}`,
      name: sessionName(chat),
      state: session === undefined ? null : stateOf(view, session),
      target: { kind: 'chat', id: chat.id },
    }
  })
}
