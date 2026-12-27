import { create } from 'zustand'
import type { Issue } from '../../../src/shared/issues'
import type { RemoteAddress } from '../../../src/shared/remote'
import type { WindowsPty } from '../../../src/shared/windows-pty'
import type { QueuedIssue } from '../../../src/shared/work-queue'
import type { LinkState } from '../remote/computer-link'
import type {
  Agent,
  HostSession,
  ProjectFolder,
  RemoteProject,
  SavedSession,
  Worktree,
} from '../remote/host'
import type { SessionSignals } from './session-watch'

/** A computer the phone paired with: by the fingerprint of its certificate, and where it is. */
export interface PairedComputer {
  id: string
  name: string
  /**
   * Its addresses, without the port: all are tried at once, as the phone
   * cannot tell which network the two share now.
   */
  hosts: string[]
  port: number
  /** The relay it is reached through from other networks, if it has one. */
  relay: RemoteAddress | null
}

/** A session that runs on a computer, or ended there and is kept for reading. */
export interface SessionView {
  info: HostSession
  /** Whether the computer's snapshot of it was read: until then its name and light are not known. */
  known: boolean
  customName: string | null
  createdAt: number
  signals: SessionSignals
}

/** What the phone knows of a computer: how it is connected, and what it last listed. */
export interface ComputerView {
  link: LinkState
  name: string
  platform: string | null
  windowsPty: WindowsPty | null
  /** Its projects; `null` until it listed them. */
  projects: RemoteProject[] | null
  /** Whether it listed the rest of what it shows, besides its projects. */
  listed: boolean
  sessions: Record<string, SessionView>
  savedSessions: SavedSession[]
  worktrees: Record<string, Worktree[]>
  projectFolders: Record<string, ProjectFolder>
  /** The agents its sessions start with; `null` until it knows them. */
  agents: Agent[] | null
  /** Its issues; `null` until it listed them. */
  issues: Issue[] | null
  /**
   * The issues in its Tasks page's queue; `null` until it told them, as a
   * computer of a version before the queue was kept there never does.
   */
  queued: QueuedIssue[] | null
  /** The issues the phone is sending to their agents: their worktrees are being made. */
  sending: number[]
}

export interface HootState {
  /** Whether the paired computers were read. */
  loaded: boolean
  computers: PairedComputer[]
  views: Record<string, ComputerView>
}

export const useHoot = create<HootState>(() => ({ loaded: false, computers: [], views: {} }))

export function emptyView(name: string): ComputerView {
  return {
    link: 'connecting',
    name,
    platform: null,
    windowsPty: null,
    projects: null,
    listed: false,
    sessions: {},
    savedSessions: [],
    worktrees: {},
    projectFolders: {},
    agents: null,
    issues: null,
    queued: null,
    sending: [],
  }
}

/** Changes what the phone knows of a computer, while it is one of the paired. */
export function updateView(
  id: string,
  change: (view: ComputerView) => Partial<ComputerView> | null,
): void {
  useHoot.setState((state) => {
    const view = state.views[id]
    if (view === undefined) return state
    const changed = change(view)
    if (changed === null) return state
    return { views: { ...state.views, [id]: { ...view, ...changed } } }
  })
}

/** Changes one session of a computer, while it is listed. */
export function updateSession(
  computerId: string,
  sessionId: string,
  change: (session: SessionView) => Partial<SessionView>,
): void {
  updateView(computerId, (view) => {
    const session = view.sessions[sessionId]
    if (session === undefined) return null
    return { sessions: { ...view.sessions, [sessionId]: { ...session, ...change(session) } } }
  })
}
