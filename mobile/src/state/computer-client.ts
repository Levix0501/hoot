import { randomUUID } from 'expo-crypto'
import { z } from 'zod'
import { messages } from '../../../src/shared/i18n/messages'
import type { ChatOutcome, ChatResult, ChatTurn } from '../../../src/shared/issue-chat'
import type { Issue, NewIssue } from '../../../src/shared/issues'
import type { QueueResult } from '../../../src/shared/work-queue'
import type { Transport } from '../remote/channel'
import { ComputerLink, type HostRpc, type Whereabouts } from '../remote/computer-link'
import {
  byRoot,
  hostAgent,
  hostChat,
  hostChatActivity,
  hostChatResult,
  hostCreateChatResult,
  hostCreateSavedResult,
  hostHookEvent,
  hostIssue,
  hostIssueResult,
  hostList,
  hostProjectFolder,
  hostQueued,
  hostQueueResult,
  hostSavedSession,
  hostSendIssueResult,
  hostSession,
  hostSnapshot,
  hostStartResult,
  hostState,
  hostWorktree,
  readable,
  remoteProjects,
  terminalSize,
  type ClientFunctions,
  type HostSession,
  type Snapshot,
  type StartSessionRequest,
  type Welcome,
} from '../remote/host'
import { NO_SIGNALS, SessionWatch } from './session-watch'
import { updateSession, updateView, useHoot, type PairedComputer, type SessionView } from './store'
import { writerActivity } from './writer'

/** What a session's terminal on the phone is told. */
export interface TerminalSink {
  /** The session's screen anew: cleared, at the size the computer's terminal has, if known. */
  reset(size: { cols: number; rows: number } | null): void
  write(data: string): void
  resize(cols: number, rows: number): void
  /** What the computer kept of the screen has been written: what the terminal sends now is the user's. */
  hydrated(): void
}

export interface TerminalSize {
  cols: number
  rows: number
}

/** The terminal on the phone that shows one of the computer's sessions. */
interface Attachment {
  id: string
  sink: TerminalSink
  /** Until what the computer kept of the screen has been written. */
  hydrating: boolean
  /** Output that came meanwhile, written after what was kept, but what that holds already. */
  held: { data: string; seq: number | null }[]
  /** The size the phone has room for. */
  room: TerminalSize | null
  /** Counts the times it was shown anew: only the last of them writes. */
  shown: number
}

export type ActionResult = { ok: true; sessionId: string } | { ok: false; message: string }

function noop(): void {}

/** Output of a session whose snapshot was not read yet. */
interface HeldOutput {
  data: string
  seq: number | null
}

/** Which program took the foreground of a session whose snapshot was not read yet, from which. */
interface HeldProgram {
  program: string
  before: string | null
}

type HeldEvent = HeldOutput | HeldProgram

function isProgram(event: HeldEvent): event is HeldProgram {
  return 'program' in event
}

function sizeOf(event: HeldEvent): number {
  return isProgram(event) ? event.program.length : event.data.length
}

/** The most held for sessions whose snapshots were not read yet, in characters. */
const MAX_HELD = 16 * 1024 * 1024

/** How many snapshots are read at a time. */
const SNAPSHOTS_AT_ONCE = 2

const sessionDataArguments = z.tuple([
  z.string(),
  z.string(),
  z.number().int().nonnegative().nullable().catch(null),
])

function failure(error: unknown): { ok: false; message: string } {
  return { ok: false, message: error instanceof Error ? error.message : String(error) }
}

/** Whether a call failed as the computer has no such function: its Hoot is of an earlier version. */
function unknownFunction(error: unknown): boolean {
  return error instanceof Error && /^\[birpc\] function ".*" not found$/.test(error.message)
}

function newSession(info: HostSession): SessionView {
  return { info, known: false, customName: null, createdAt: Date.now(), signals: NO_SIGNALS }
}

/**
 * The phone's side of one computer: its connection, and what it lists and
 * tells, kept in the store as the screens show it. Each session's light and
 * name follow its output from the snapshot the computer kept of it on; the
 * session shown on the phone gets its screen, and then its output.
 */
export class ComputerClient {
  private readonly link: ComputerLink
  private rpc: HostRpc | null = null
  private readonly watches = new Map<string, SessionWatch>()
  /** What arrived for sessions whose snapshots were not read yet, in order. */
  private readonly held = new Map<string, HeldEvent[]>()
  private heldSize = 0
  /** The sessions whose snapshots are to be read. */
  private readonly toRead: string[] = []
  private reading = 0
  private attachment: Attachment | null = null
  private active = true
  /** The issues of a listing the computer has sent parts of (see `issuesListing`). */
  private listing: Issue[] = []

  constructor(
    private readonly computer: PairedComputer,
    transport: Transport,
    phoneName: () => string,
    private readonly kept: {
      /** Where the computer is, as the phone keeps it now. */
      where(): Whereabouts
      /** The computer welcomed the phone under this name. */
      named(name: string): void
      /** The computer told the addresses it has now, welcoming the phone at `reached`. */
      located(told: string[], reached: string): void
    },
  ) {
    this.link = new ComputerLink({
      transport,
      id: computer.id,
      where: () => kept.where(),
      name: phoneName,
      functions: this.functions(),
      changed: (link) => updateView(computer.id, () => ({ link })),
      connected: (rpc, welcome, host) => this.connected(rpc, welcome, host),
      disconnected: (rpc) => this.disconnected(rpc),
    })
  }

  start(): void {
    this.link.start()
  }

  stop(): void {
    this.link.stop()
  }

  /** The app went to the background, or came back. */
  setActive(active: boolean): void {
    if (active === this.active) return
    this.active = active
    if (active) this.link.resume()
    else this.link.pause()
  }

  reconnect(): void {
    this.link.reconnect()
  }

  private get id(): string {
    return this.computer.id
  }

  private sessions(): Record<string, SessionView> {
    return useHoot.getState().views[this.id]?.sessions ?? {}
  }

  private connected(rpc: HostRpc, welcome: Welcome, host: string): void {
    this.rpc = rpc
    updateView(this.id, () => ({
      name: welcome.name,
      platform: welcome.platform,
      windowsPty: welcome.windowsPty,
    }))
    if (welcome.name !== this.computer.name) this.kept.named(welcome.name)
    if (welcome.addresses !== undefined) this.kept.located(welcome.addresses, host)
    if (this.attachment !== null) void this.hydrate(this.attachment)
  }

  private disconnected(rpc: HostRpc): void {
    if (this.rpc !== rpc) return
    this.rpc = null
    this.listing = []
    // What came meanwhile is missed: the snapshots are read again once it is back.
    this.watches.clear()
    this.held.clear()
    this.heldSize = 0
    this.toRead.length = 0
    this.reading = 0
  }

  /** Calls one of the computer's functions that answer nothing, while it is connected. */
  private tell(call: (rpc: HostRpc) => unknown): void {
    const { rpc } = this
    if (rpc === null) return
    try {
      const result = call(rpc)
      if (result instanceof Promise) result.catch(() => {})
    } catch {
      // The connection closed meanwhile.
    }
  }

  private functions(): ClientFunctions {
    return {
      projectsChanged: (projects) => {
        const parsed = remoteProjects.safeParse(projects)
        if (parsed.success) updateView(this.id, () => ({ projects: parsed.data }))
      },
      listed: (state) => {
        const parsed = hostState.safeParse(state)
        if (!parsed.success) return
        const { data } = parsed
        this.takeSessions(readable(hostSession, data.sessions), true)
        updateView(this.id, () => ({
          listed: true,
          savedSessions: readable(hostSavedSession, data.savedSessions),
          chats: readable(hostChat, data.chats),
          worktrees: Object.fromEntries(
            byRoot(data.worktrees).map(([root, list]) => [
              root,
              readable(hostWorktree, hostList.safeParse(list).data ?? []),
            ]),
          ),
          projectFolders: Object.fromEntries(
            byRoot(data.projectFolders).flatMap(([root, folder]) => {
              const read = hostProjectFolder.safeParse(folder)
              return read.success ? [[root, read.data] as const] : []
            }),
          ),
          agents: data.agents === null ? null : readable(hostAgent, data.agents),
        }))
      },
      sessionData: (...args) => {
        const parsed = sessionDataArguments.safeParse(args)
        if (parsed.success) this.takeData(...parsed.data)
      },
      sessionUpdated: (value) => {
        const parsed = hostSession.safeParse(value)
        if (!parsed.success) return
        const info = parsed.data
        const before = this.sessions()[info.id]
        if (before === undefined) return
        if (info.program !== null && info.program !== before.info.program) {
          const watch = this.watches.get(info.id)
          if (watch !== undefined) watch.foregroundChanged(info.program)
          // For its snapshot to go on from, in order with its output.
          else this.hold(info.id, { program: info.program, before: before.info.program })
        }
        updateSession(this.id, info.id, () => ({ info }))
      },
      sessionHookEvent: (id, report) => {
        const parsed = hostHookEvent.safeParse(report)
        if (typeof id === 'string' && parsed.success) this.watches.get(id)?.hookEvent(parsed.data)
      },
      sessionsAdded: (sessions) => {
        const parsed = hostList.safeParse(sessions)
        if (parsed.success) this.takeSessions(readable(hostSession, parsed.data), false)
      },
      sessionClosed: (id) => {
        if (typeof id !== 'string') return
        this.forget(id)
        updateView(this.id, (view) => {
          if (view.sessions[id] === undefined) return null
          const { [id]: _closed, ...sessions } = view.sessions
          return { sessions }
        })
      },
      sessionRenamed: (id, name) => {
        if (typeof id !== 'string' || (typeof name !== 'string' && name !== null)) return
        updateSession(this.id, id, () => ({ customName: name }))
      },
      sessionResized: (id, cols, rows) => {
        const size = terminalSize.safeParse({ cols, rows })
        const { attachment } = this
        if (!size.success || attachment === null || attachment.id !== id || attachment.hydrating) {
          return
        }
        attachment.sink.resize(size.data.cols, size.data.rows)
      },
      savedSessionsChanged: (sessions) => {
        const parsed = hostList.safeParse(sessions)
        if (!parsed.success) return
        updateView(this.id, () => ({ savedSessions: readable(hostSavedSession, parsed.data) }))
      },
      chatsChanged: (chats) => {
        const parsed = hostList.safeParse(chats)
        if (parsed.success) updateView(this.id, () => ({ chats: readable(hostChat, parsed.data) }))
      },
      worktreesChanged: (root, worktrees) => {
        const parsed = hostList.safeParse(worktrees)
        if (typeof root !== 'string' || !parsed.success) return
        const listed = readable(hostWorktree, parsed.data)
        updateView(this.id, (view) => ({ worktrees: { ...view.worktrees, [root]: listed } }))
      },
      worktreesRemoved: (root, paths) => {
        const parsed = z.array(z.string()).safeParse(paths)
        if (typeof root !== 'string' || !parsed.success) return
        const removed = new Set(parsed.data)
        updateView(this.id, (view) => ({
          worktrees: {
            ...view.worktrees,
            [root]: (view.worktrees[root] ?? []).filter((worktree) => !removed.has(worktree.path)),
          },
        }))
      },
      projectFolderChanged: (root, folder) => {
        const parsed = hostProjectFolder.safeParse(folder)
        if (typeof root !== 'string' || !parsed.success) return
        updateView(this.id, (view) => ({
          projectFolders: { ...view.projectFolders, [root]: parsed.data },
        }))
      },
      agentsChanged: (agents) => {
        if (agents === null) {
          updateView(this.id, () => ({ agents: null }))
          return
        }
        const parsed = hostList.safeParse(agents)
        if (parsed.success)
          updateView(this.id, () => ({ agents: readable(hostAgent, parsed.data) }))
      },
      issuesListing: (issues) => {
        const parsed = hostList.safeParse(issues)
        if (parsed.success) this.listing.push(...readable(hostIssue, parsed.data))
      },
      issuesListed: () => {
        const issues = this.listing
        this.listing = []
        updateView(this.id, () => ({ issues }))
      },
      issuesChanged: (issues) => {
        const parsed = hostList.safeParse(issues)
        if (!parsed.success) return
        const changed = readable(hostIssue, parsed.data)
        const ids = new Set(changed.map((issue) => issue.id))
        updateView(this.id, (view) =>
          view.issues === null
            ? null
            : { issues: [...view.issues.filter((issue) => !ids.has(issue.id)), ...changed] },
        )
      },
      issuesDeleted: (ids) => {
        const parsed = z.array(z.number()).safeParse(ids)
        if (!parsed.success) return
        const deleted = new Set(parsed.data)
        updateView(this.id, (view) =>
          view.issues === null
            ? null
            : { issues: view.issues.filter((issue) => !deleted.has(issue.id)) },
        )
      },
      queueChanged: (queued) => {
        const parsed = hostList.safeParse(queued)
        if (parsed.success)
          updateView(this.id, () => ({ queued: readable(hostQueued, parsed.data) }))
      },
      issueChatActivity: (conversation, activity) => {
        const parsed = hostChatActivity.safeParse(activity)
        if (typeof conversation === 'string' && parsed.success) {
          writerActivity(this.id, conversation, parsed.data)
        }
      },
      // What the phone does not show.
      archivedChanged: noop,
      filesChanged: noop,
      routinesListing: noop,
      routinesListed: noop,
    }
  }

  /**
   * Takes the sessions the computer listed, all of them, or those that
   * started: each new one's snapshot is read, and with all of them listed,
   * those no longer there go.
   */
  private takeSessions(infos: HostSession[], all: boolean): void {
    const listed = new Set(infos.map((info) => info.id))
    if (all) {
      for (const id of this.watches.keys()) if (!listed.has(id)) this.forget(id)
    }
    updateView(this.id, (view) => {
      const sessions: Record<string, SessionView> = all ? {} : { ...view.sessions }
      for (const info of infos) {
        const known = view.sessions[info.id]
        sessions[info.id] = known === undefined ? newSession(info) : { ...known, info }
      }
      return { sessions }
    })
    for (const info of infos) {
      if (!this.watches.has(info.id)) this.queueSnapshot(info.id)
    }
  }

  private forget(id: string): void {
    this.watches.delete(id)
    this.dropHeld(id)
    const index = this.toRead.indexOf(id)
    if (index !== -1) this.toRead.splice(index, 1)
  }

  private takeData(id: string, data: string, seq: number | null): void {
    const watch = this.watches.get(id)
    if (watch !== undefined) watch.write(data)
    else this.hold(id, { data, seq })
    const { attachment } = this
    if (attachment?.id !== id) return
    if (attachment.hydrating) attachment.held.push({ data, seq })
    else attachment.sink.write(data)
  }

  private hold(id: string, event: HeldEvent): void {
    const size = sizeOf(event)
    if (this.heldSize + size > MAX_HELD) return
    const held = this.held.get(id)
    if (held === undefined) this.held.set(id, [event])
    else held.push(event)
    this.heldSize += size
  }

  private dropHeld(id: string): HeldEvent[] {
    const held = this.held.get(id) ?? []
    this.held.delete(id)
    for (const event of held) this.heldSize -= sizeOf(event)
    return held
  }

  private queueSnapshot(id: string): void {
    if (!this.toRead.includes(id)) this.toRead.push(id)
    this.readSnapshots()
  }

  private readSnapshots(): void {
    const { rpc } = this
    if (rpc === null) return
    while (this.reading < SNAPSHOTS_AT_ONCE && this.toRead.length > 0) {
      const id = this.toRead.shift()!
      this.reading++
      void this.readSnapshot(rpc, id).finally(() => {
        if (rpc !== this.rpc) return
        this.reading--
        this.readSnapshots()
      })
    }
  }

  /** What the computer kept of a session's screen, or `null` when it has none. */
  private async snapshotOf(rpc: HostRpc, id: string): Promise<Snapshot | null> {
    const parsed = hostSnapshot.nullable().safeParse(await rpc.getSessionSnapshot(id))
    return parsed.success ? parsed.data : null
  }

  /** Follows a session from what the computer kept of it on, for its light and name. */
  private async readSnapshot(rpc: HostRpc, id: string): Promise<void> {
    let snapshot: Snapshot | null
    try {
      snapshot = await this.snapshotOf(rpc, id)
    } catch {
      return
    }
    if (rpc !== this.rpc) return
    const session = this.sessions()[id]
    const held = this.dropHeld(id)
    if (session === undefined || this.watches.has(id)) return
    const watch = new SessionWatch(
      {
        toolId: session.info.toolId,
        status: () => (this.sessions()[id]?.info.status === 'exited' ? 'exited' : 'running'),
        viewed: () => this.active && this.attachment?.id === id,
        changed: (signals) => updateSession(this.id, id, () => ({ signals })),
      },
      snapshot,
    )
    // Most likely its shell, where the computer's terminal did not keep which
    // program is: the one before those that took the foreground meanwhile.
    const changed = held.find(isProgram)
    const program = changed === undefined ? session.info.program : changed.before
    if (program !== null && snapshot?.programStatus === undefined) {
      watch.foregroundChanged(program)
    }
    for (const event of held) {
      if (isProgram(event)) watch.foregroundChanged(event.program)
      else if (snapshot === null || event.seq === null || event.seq > snapshot.seq) {
        watch.write(event.data)
      }
    }
    if (this.active && this.attachment?.id === id) watch.seen()
    this.watches.set(id, watch)
    updateSession(this.id, id, () => ({
      known: true,
      signals: watch.signals,
      ...(snapshot !== null && { customName: snapshot.customName, createdAt: snapshot.createdAt }),
    }))
  }

  /**
   * Shows a session in a terminal on the phone: what the computer kept of
   * its screen, then its output as it comes. Returns what stops it.
   */
  attach(id: string, sink: TerminalSink): () => void {
    const attachment: Attachment = { id, sink, hydrating: true, held: [], room: null, shown: 0 }
    this.attachment = attachment
    this.watches.get(id)?.seen()
    if (this.rpc !== null) void this.hydrate(attachment)
    return () => {
      if (this.attachment !== attachment) return
      this.attachment = null
      this.tell((rpc) => rpc.leaveSession(id))
    }
  }

  private async hydrate(attachment: Attachment): Promise<void> {
    const { rpc } = this
    if (rpc === null) return
    const shown = ++attachment.shown
    attachment.hydrating = true
    attachment.held = []
    if (attachment.room !== null) {
      const { cols, rows } = attachment.room
      this.tell((connected) => connected.resizeSession(attachment.id, cols, rows))
    }
    let snapshot: Snapshot | null = null
    try {
      snapshot = await this.snapshotOf(rpc, attachment.id)
    } catch {
      // Shown from what comes.
    }
    if (this.attachment !== attachment || this.rpc !== rpc || attachment.shown !== shown) return
    attachment.sink.reset(snapshot && { cols: snapshot.cols, rows: snapshot.rows })
    if (snapshot !== null) attachment.sink.write(snapshot.snapshot + snapshot.tail)
    for (const chunk of attachment.held) {
      if (snapshot === null || chunk.seq === null || chunk.seq > snapshot.seq) {
        attachment.sink.write(chunk.data)
      }
    }
    attachment.held = []
    attachment.hydrating = false
    attachment.sink.hydrated()
  }

  /** Shows the session anew, in a terminal that lost what it showed. */
  reshow(id: string): void {
    const { attachment } = this
    if (attachment !== null && attachment.id === id) void this.hydrate(attachment)
  }

  /** The room the phone has for the session it shows, which the computer sizes its terminal to. */
  setRoom(id: string, size: TerminalSize): void {
    const { attachment } = this
    if (attachment?.id !== id) return
    attachment.room = size
    this.tell((rpc) => rpc.resizeSession(id, size.cols, size.rows))
  }

  /** What the user typed in the session shown, once its screen is in place. */
  write(id: string, data: string, binary: boolean): void {
    const { attachment } = this
    if (attachment?.id !== id || attachment.hydrating) return
    this.tell((rpc) => rpc.writeSession(id, data, binary))
  }

  /** The app's window got the focus: the computer looks at its worktrees and folders again. */
  focused(): void {
    this.tell((rpc) => rpc.windowFocused())
  }

  private async call<T>(run: (rpc: HostRpc) => Promise<T>): Promise<T> {
    const { rpc } = this
    if (rpc === null) throw new Error(messages().phone.isOffline(this.computer.name))
    return run(rpc)
  }

  /** Starts a session, unless one of the same saved session or chat runs already. */
  private async startSession(
    request: Omit<StartSessionRequest, 'id' | 'cols' | 'rows'>,
    size: TerminalSize,
  ): Promise<ActionResult> {
    const sessions = Object.values(this.sessions())
    const same = (session: SessionView) =>
      (request.savedSessionId !== null && session.info.savedSessionId === request.savedSessionId) ||
      (request.chatId !== null && session.info.chatId === request.chatId)
    const running = sessions.find((session) => same(session) && session.info.status === 'running')
    if (running !== undefined) return { ok: true, sessionId: running.info.id }
    try {
      // One that ended unexpectedly is kept for reading: continuing it starts a new one.
      for (const ended of sessions.filter(same)) {
        await this.call((rpc) => Promise.resolve(rpc.closeSession(ended.info.id)))
      }
      const id = randomUUID()
      const answer = await this.call((rpc) =>
        Promise.resolve(rpc.startSession({ ...request, id, ...size })),
      )
      const parsed = hostStartResult.safeParse(answer)
      if (!parsed.success) return { ok: false, message: messages().phone.noAnswer }
      if (!parsed.data.ok) return parsed.data
      this.takeSessions([parsed.data.session], false)
      return { ok: true, sessionId: parsed.data.session.id }
    } catch (error) {
      return failure(error)
    }
  }

  /** Opens a saved session: its agent, continuing its conversation, unless it runs already. */
  openSaved(savedId: string, size: TerminalSize): Promise<ActionResult> {
    const saved = useHoot
      .getState()
      .views[this.id]?.savedSessions.find((candidate) => candidate.id === savedId)
    if (saved === undefined) {
      return Promise.resolve({ ok: false, message: messages().phone.sessionGone })
    }
    return this.startSession(
      {
        projectRoot: saved.projectRoot,
        worktreePath: saved.worktreePath,
        chatId: null,
        savedSessionId: saved.id,
        toolId: saved.toolId,
        agentId: null,
        issueId: null,
      },
      size,
    )
  }

  /** Opens a chat: its agent, continuing its conversation, unless it runs already. */
  openChat(chatId: string, size: TerminalSize): Promise<ActionResult> {
    const chat = useHoot
      .getState()
      .views[this.id]?.chats.find((candidate) => candidate.id === chatId)
    if (chat === undefined) {
      return Promise.resolve({ ok: false, message: messages().phone.chatGone })
    }
    return this.startSession(
      {
        projectRoot: chat.folder,
        worktreePath: null,
        chatId: chat.id,
        savedSessionId: null,
        toolId: chat.toolId,
        agentId: null,
        issueId: null,
      },
      size,
    )
  }

  /** A new session of an agent in a project's folder, or one of its worktrees. */
  async newSession(
    root: string,
    worktreePath: string | null,
    agentId: string,
    size: TerminalSize,
  ): Promise<ActionResult> {
    try {
      const answer = await this.call((rpc) =>
        Promise.resolve(rpc.createSavedSession(root, worktreePath, agentId)),
      )
      const parsed = hostCreateSavedResult.safeParse(answer)
      if (!parsed.success) return { ok: false, message: messages().phone.noAnswer }
      if (!parsed.data.ok) return parsed.data
      const saved = parsed.data.session
      updateView(this.id, (view) => ({
        savedSessions: view.savedSessions.some((candidate) => candidate.id === saved.id)
          ? view.savedSessions
          : [...view.savedSessions, saved],
      }))
      return await this.openSaved(saved.id, size)
    } catch (error) {
      return failure(error)
    }
  }

  /** A new chat with an agent. */
  async newChat(agentId: string, size: TerminalSize): Promise<ActionResult> {
    try {
      const answer = await this.call((rpc) => Promise.resolve(rpc.createChat(agentId)))
      const parsed = hostCreateChatResult.safeParse(answer)
      if (!parsed.success) return { ok: false, message: messages().phone.noAnswer }
      if (!parsed.data.ok) return parsed.data
      const { chat } = parsed.data
      updateView(this.id, (view) => ({
        chats: [chat, ...view.chats.filter((candidate) => candidate.id !== chat.id)],
      }))
      return await this.openChat(chat.id, size)
    } catch (error) {
      return failure(error)
    }
  }

  /** A Terminal session: the computer's default shell, in a project's folder or a worktree. */
  newTerminal(
    root: string,
    worktreePath: string | null,
    size: TerminalSize,
  ): Promise<ActionResult> {
    return this.startSession(
      {
        projectRoot: root,
        worktreePath,
        chatId: null,
        savedSessionId: null,
        toolId: 'shell',
        agentId: null,
        issueId: null,
      },
      size,
    )
  }

  /** Ends a session on the computer. */
  async closeSession(id: string): Promise<void> {
    try {
      await this.call((rpc) => Promise.resolve(rpc.closeSession(id)))
    } catch {
      // Offline: it stays.
    }
  }

  /** Why a call failed, as the user is told: a computer of an earlier version is to be updated. */
  private failed(error: unknown): { ok: false; message: string } {
    if (!unknownFunction(error)) return failure(error)
    const name = useHoot.getState().views[this.id]?.name ?? this.computer.name
    return { ok: false, message: messages().phone.updateHootOn(name) }
  }

  /** Makes an issue on the computer, which it lists before it answers. */
  async createIssue(
    issue: NewIssue,
  ): Promise<{ ok: true; issue: Issue } | { ok: false; message: string }> {
    try {
      const parsed = hostIssueResult.safeParse(
        await this.call((rpc) => Promise.resolve(rpc.createIssue(issue))),
      )
      return parsed.success ? parsed.data : { ok: false, message: messages().phone.noAnswer }
    } catch (error) {
      return this.failed(error)
    }
  }

  /** Changes the computer's queue, which it tells before it answers. */
  private async changeQueue(change: (rpc: HostRpc) => unknown): Promise<QueueResult> {
    try {
      const parsed = hostQueueResult.safeParse(
        await this.call((rpc) => Promise.resolve(change(rpc))),
      )
      return parsed.success ? parsed.data : { ok: false, message: messages().phone.noAnswer }
    } catch (error) {
      return this.failed(error)
    }
  }

  /** Adds an issue to the queue for an agent, at its end. */
  enqueue(issueId: number, agentId: string): Promise<QueueResult> {
    return this.changeQueue((rpc) => rpc.enqueueIssue(issueId, agentId))
  }

  /** Takes an issue out of the queue; it stays an issue. */
  dequeue(issueId: number): Promise<QueueResult> {
    return this.changeQueue((rpc) => rpc.dequeueIssue(issueId))
  }

  /** Queues an issue for another agent, in its place. */
  setQueuedAgent(issueId: number, agentId: string): Promise<QueueResult> {
    return this.changeQueue((rpc) => rpc.setQueuedAgent(issueId, agentId))
  }

  private setSending(issueId: number, sending: boolean): void {
    updateView(this.id, (view) => ({
      sending: sending
        ? [...view.sending.filter((id) => id !== issueId), issueId]
        : view.sending.filter((id) => id !== issueId),
    }))
  }

  /**
   * Starts an agent on an issue, the one it is queued for unless another is
   * given: the computer makes it a worktree of its own and a saved session
   * sent the issue first, which then starts here.
   */
  async startIssue(issueId: number, size: TerminalSize, agentId?: string): Promise<ActionResult> {
    const view = useHoot.getState().views[this.id]
    const issue = view?.issues?.find((candidate) => candidate.id === issueId)
    const project = view?.projects?.find((candidate) => candidate.id === issue?.projectId)
    const agent = agentId ?? view?.queued?.find((entry) => entry.issueId === issueId)?.agent.id
    if (view === undefined || issue === undefined || project === undefined || agent === undefined) {
      return { ok: false, message: messages().phone.issueGone }
    }
    if (view.sending.includes(issueId)) {
      return { ok: false, message: messages().phone.agentStarting }
    }
    this.setSending(issueId, true)
    try {
      const parsed = hostSendIssueResult.safeParse(
        await this.call((rpc) =>
          Promise.resolve(rpc.sendIssueToAgent(project.root, issueId, agent)),
        ),
      )
      if (!parsed.success) return { ok: false, message: messages().phone.noAnswer }
      if (!parsed.data.ok) return parsed.data
      const saved = parsed.data.session
      updateView(this.id, (current) => ({
        savedSessions: current.savedSessions.some((candidate) => candidate.id === saved.id)
          ? current.savedSessions
          : [...current.savedSessions, saved],
      }))
      return await this.openSaved(saved.id, size)
    } catch (error) {
      return this.failed(error)
    } finally {
      this.setSending(issueId, false)
    }
  }

  /** Says a turn to the agent that writes issues on the computer. */
  async sendIssueChat(turn: ChatTurn): Promise<ChatResult<ChatOutcome>> {
    try {
      const parsed = hostChatResult.safeParse(
        await this.call((rpc) => Promise.resolve(rpc.sendIssueChat(turn))),
      )
      return parsed.success ? parsed.data : { ok: false, message: messages().phone.noAnswer }
    } catch (error) {
      return this.failed(error)
    }
  }

  /** Stops what the agent that writes issues does in a conversation. */
  stopIssueChat(conversation: string): void {
    this.tell((rpc) => rpc.stopIssueChat(conversation))
  }

  /** A conversation with the agent that writes issues is over. */
  forgetIssueChat(conversation: string): void {
    this.tell((rpc) => rpc.forgetIssueChat(conversation))
  }
}
