import { setTimeout as delay } from 'node:timers/promises'
import { Terminal } from '@xterm/headless'
import {
  ProgramStatusRecords,
  watchProgramStatus,
  type ProgramState,
} from '../../shared/program-status'
import type { PtySessionSnapshot } from '../../shared/pty-protocol'
import type { WorktreeInfo } from '../../shared/worktrees'
import type { WorktreeDeletion } from './worktree-service'

/** A merge of a worktree by the agent of a saved session in it, as it starts. */
export interface WorktreeMerge {
  projectRoot: string
  worktreePath: string
  /** The issue the worktree is for, while it is one of the project's; `null` for none. */
  issueId: number | null
  /** The saved session in the worktree whose agent merges it. */
  savedSessionId: string
  /**
   * The session of the saved session that runs now, followed from what its
   * terminal holds; `null` while one is still to start, which is followed
   * from its start.
   */
  runningSessionId: string | null
  /**
   * What its agent is asked once it is at rest (see `mergeRequest`); `null`
   * when it was asked already, in the first message of a new session.
   */
  request: string | null
}

/** What a session's terminal held at a moment, as the background terminal host keeps it. */
export type TerminalSnapshot = Pick<
  PtySessionSnapshot,
  'snapshot' | 'tail' | 'seq' | 'programStatus'
>

/** Follows what the program of a session reports of its status (see `watchProgramStatus`). */
export interface StatusFollower {
  /** Takes in the session's output, in the order it came. */
  write(data: string): void
  /**
   * Takes in that the program's own agent ended its turn at `stoppedAt`, in
   * milliseconds since the Unix epoch, and is at rest while commands it
   * started run on in the background, though it still reports that it works
   * (see `ProgramStatusWatch.agentRested`): once what was written before has
   * been read.
   */
  agentRested(stoppedAt: number): void
  /** Whether the program takes pasted text between brackets, as it asked its terminal to. */
  bracketedPaste(): boolean
  /** Settles once everything written so far has been read. */
  flushed(): Promise<void>
  dispose(): void
}

export interface WorktreeMergesOptions {
  /** The saved session whose agent a session runs, if any. */
  savedSessionIdOf(sessionId: string): string | null
  /**
   * What a session's terminal holds now, for another terminal to go on from,
   * leaving the window's as it is (see `SessionManager.getSnapshot`); `null`
   * for a session that is gone or still starting.
   */
  snapshot(sessionId: string): Promise<TerminalSnapshot | null>
  /** Writes to the program of a session, as if the user typed it. */
  write(sessionId: string, data: string): void
  /**
   * Follows the output of a session for what its program reports of its
   * status, calling `changed` whenever that changes (see
   * `followProgramStatus`): from its start, or going on from a snapshot of its
   * terminal, before the output after it.
   */
  followStatus(
    changed: (status: ProgramState | null) => void,
    from?: TerminalSnapshot,
  ): StatusFollower
  /**
   * Deletes a worktree once that would lose no work (see
   * `WorktreeService.delete`), closing its sessions first.
   */
  deleteWorktree(projectRoot: string, worktreePath: string): Promise<WorktreeDeletion>
  /** Makes an issue done, unless it is done or canceled already, or gone. */
  completeIssue(issueId: number): void
  /** Tells the user why a worktree that was merged could not be deleted. */
  deletionFailed(projectRoot: string, worktreePath: string, message: string): void
  /** How long a saved session that is to start may take to start, in milliseconds. */
  startTimeoutMs?: number
  /** How long after pasting the request Enter is pressed, in milliseconds. */
  enterDelayMs?: number
}

/** A session a merge follows, with its follower once it has one. */
interface Followed {
  sessionId: string
  /** `null` while the snapshot of its terminal is being read. */
  follower: StatusFollower | null
  /**
   * What came meanwhile, in order: its output, with the sequence number of
   * each chunk, and news that its agent is at rest (see `agentRested`).
   */
  early: Array<{ data: string; seq: number | undefined } | { stoppedAt: number }>
}

interface RunningMerge extends WorktreeMerge {
  followed: Followed | null
  /** What the program of the followed session last reported of its status; `null` before it did. */
  status: ProgramState | null
  /** Whether the request was pasted, with Enter still to be pressed. */
  pasted: boolean
  sending: boolean
  /** Whether the worktree is being deleted, and whether to try again then. */
  deleting: boolean
  deleteAgain: boolean
  /** Ends the merge if no session of its saved session starts in time. */
  timer: ReturnType<typeof setTimeout> | null
}

const START_TIMEOUT_MS = 60_000
const ENTER_DELAY_MS = 50

/**
 * Whether a program is at rest, ready for a message: idle, done, or stopped by
 * an error, rather than working or waiting for the user, as on a question
 * whose answer Enter would give.
 */
function atRest(status: ProgramState | null): boolean {
  return status === 'idle' || status === 'done' || status === 'error'
}

/**
 * The request as pasted: the escape character, which could end the paste or
 * start a command, shown as its picture instead, and each line break as the
 * terminal sends one; between the brackets of a paste when the program takes
 * them.
 */
export function pastedRequest(request: string, bracketed: boolean): string {
  const text = request.replaceAll('\x1b', '\u241b').replace(/\r?\n/g, '\r')
  return bracketed ? `\x1b[200~${text}\x1b[201~` : text
}

function mergeKey(projectRoot: string, worktreePath: string): string {
  return JSON.stringify([projectRoot, worktreePath])
}

/**
 * Follows the merges of worktrees by their own agents, from the moment each
 * starts, one per worktree:
 *
 * - Its agent is sent the request once it is at rest: at once when it is,
 *   once it stops working or waiting for the user otherwise, and for a saved
 *   session that is to start, once it is ready. An agent that ended its turn
 *   while commands it started run on in the background is at rest, though it
 *   still reports that it works (see `agentRested`). The request is pasted, then
 *   Enter is pressed, unless the agent asks the user something meanwhile,
 *   which Enter would answer: then once it is at rest again.
 * - Each time its agent comes to rest after that, the worktree is deleted,
 *   unless that would lose work, as before the agent merged it (see
 *   `WorktreeService.delete`): its sessions close then, its own too, and the
 *   issue it was for is done. Anything left, such as a branch not merged,
 *   keeps the worktree, and its agent's session with what it said of it.
 *
 * A merge ends there, or as soon as its session closes or ends otherwise,
 * as when the user closes it, or the worktree is gone: what becomes of the
 * worktree after that is none of its business. Merges are kept in memory
 * only: those of a Hoot that restarts while their agents run end with it.
 */
export class WorktreeMerges {
  /** By `mergeKey`. */
  private readonly merges = new Map<string, RunningMerge>()

  constructor(private readonly options: WorktreeMergesOptions) {}

  /** Follows a merge from its start, in place of one of the worktree under way. */
  start(merge: WorktreeMerge): void {
    const key = mergeKey(merge.projectRoot, merge.worktreePath)
    this.end(this.merges.get(key))
    const running: RunningMerge = {
      ...merge,
      followed: null,
      status: null,
      pasted: false,
      sending: false,
      deleting: false,
      deleteAgain: false,
      timer: null,
    }
    this.merges.set(key, running)
    if (merge.runningSessionId === null) this.awaitStart(running)
    else void this.followRunning(running, merge.runningSessionId)
  }

  /**
   * The merge of a worktree under way: the saved session whose agent merges
   * it, and the session of it that runs, or `null` while one is to start.
   */
  underWay(
    projectRoot: string,
    worktreePath: string,
  ): { savedSessionId: string; sessionId: string | null } | null {
    const merge = this.merges.get(mergeKey(projectRoot, worktreePath))
    if (merge === undefined) return null
    return { savedSessionId: merge.savedSessionId, sessionId: merge.followed?.sessionId ?? null }
  }

  /** Takes in a project's worktrees as Git lists them now: the merges of those gone end. */
  worktreesChanged(projectRoot: string, worktrees: readonly WorktreeInfo[]): void {
    for (const merge of this.merges.values()) {
      if (merge.projectRoot !== projectRoot) continue
      const listed = worktrees.find((worktree) => worktree.path === merge.worktreePath)
      if (listed === undefined || listed.missing) this.end(merge)
    }
  }

  /** Takes in a project's worktrees that were gone and cleaned up: their merges end. */
  worktreesRemoved(projectRoot: string, worktreePaths: readonly string[]): void {
    for (const merge of this.merges.values()) {
      if (merge.projectRoot === projectRoot && worktreePaths.includes(merge.worktreePath)) {
        this.end(merge)
      }
    }
  }

  /**
   * Takes in output of a session: a merge's followed session's is read for
   * what its agent reports. A session of a merge's saved session that starts
   * is followed from then on, in place of any before it, as when it was
   * resumed.
   */
  sessionData(sessionId: string, data: string, seq?: number): void {
    if (this.merges.size === 0) return
    const savedSessionId = this.options.savedSessionIdOf(sessionId)
    if (savedSessionId === null) return
    const merge = [...this.merges.values()].find(
      (candidate) => candidate.savedSessionId === savedSessionId,
    )
    if (merge === undefined) return
    if (merge.followed?.sessionId !== sessionId) this.followFromStart(merge, sessionId)
    const followed = merge.followed!
    if (followed.follower === null) followed.early.push({ data, seq })
    else followed.follower.write(data)
  }

  /**
   * Takes in that a session's agent ended its turn at `stoppedAt`, in
   * milliseconds since the Unix epoch, and is at rest while commands it
   * started run on in the background (see `stopsAtRest`): for a merge that
   * follows the session, as its light has it, once what the session wrote
   * before has been read.
   */
  agentRested(sessionId: string, stoppedAt: number): void {
    for (const merge of this.merges.values()) {
      const followed = merge.followed
      if (followed?.sessionId !== sessionId) continue
      if (followed.follower === null) followed.early.push({ stoppedAt })
      else followed.follower.agentRested(stoppedAt)
    }
  }

  /** Takes in a session that closed, or whose process ended: a merge that follows it ends. */
  sessionGone(sessionId: string): void {
    for (const merge of this.merges.values()) {
      if (merge.followed?.sessionId === sessionId) this.end(merge)
    }
  }

  /** Ends every merge. */
  dispose(): void {
    for (const merge of this.merges.values()) this.end(merge)
  }

  private runs(merge: RunningMerge): boolean {
    return this.merges.get(mergeKey(merge.projectRoot, merge.worktreePath)) === merge
  }

  private end(merge: RunningMerge | undefined): void {
    if (merge === undefined || !this.runs(merge)) return
    this.merges.delete(mergeKey(merge.projectRoot, merge.worktreePath))
    if (merge.timer !== null) clearTimeout(merge.timer)
    merge.timer = null
    merge.followed?.follower?.dispose()
    merge.followed = null
  }

  /** Waits for a session of the merge's saved session to start, for so long. */
  private awaitStart(merge: RunningMerge): void {
    if (merge.timer !== null) clearTimeout(merge.timer)
    merge.timer = setTimeout(() => {
      merge.timer = null
      if (merge.followed === null) this.end(merge)
    }, this.options.startTimeoutMs ?? START_TIMEOUT_MS)
  }

  /**
   * Follows a session that runs from what its terminal holds now, and its
   * output from then on; one still starting, from its start.
   */
  private async followRunning(merge: RunningMerge, sessionId: string): Promise<void> {
    const followed: Followed = { sessionId, follower: null, early: [] }
    merge.followed = followed
    let snapshot: TerminalSnapshot | null = null
    try {
      snapshot = await this.options.snapshot(sessionId)
    } catch (error) {
      console.error('Could not read the terminal of the session', sessionId, error)
    }
    if (!this.runs(merge) || merge.followed !== followed) return
    if (snapshot === null) {
      // Starting still, it is followed from its start, with what it wrote so
      // far; gone, it is not followed at all.
      merge.followed = null
      this.awaitStart(merge)
      for (const chunk of followed.early) {
        if ('stoppedAt' in chunk) this.agentRested(sessionId, chunk.stoppedAt)
        else this.sessionData(sessionId, chunk.data, chunk.seq)
      }
      return
    }
    const follower = this.follower(merge, followed, snapshot)
    followed.follower = follower
    merge.status = ProgramStatusRecords.from(snapshot.programStatus?.records ?? []).status
    // What came after the snapshot, which does not hold it already; news of
    // rest it may hold already changes nothing then.
    for (const chunk of followed.early) {
      if ('stoppedAt' in chunk) follower.agentRested(chunk.stoppedAt)
      else if (chunk.seq === undefined || chunk.seq > snapshot.seq) follower.write(chunk.data)
    }
    followed.early = []
    await follower.flushed()
    if (this.runs(merge) && merge.followed === followed) this.act(merge)
  }

  /** Follows a session of the merge's saved session from its start, in place of any before it. */
  private followFromStart(merge: RunningMerge, sessionId: string): void {
    merge.followed?.follower?.dispose()
    if (merge.timer !== null) clearTimeout(merge.timer)
    merge.timer = null
    merge.status = null
    // Pasted into the session before it, if at all.
    merge.pasted = false
    const followed: Followed = { sessionId, follower: null, early: [] }
    followed.follower = this.follower(merge, followed)
    merge.followed = followed
  }

  private follower(
    merge: RunningMerge,
    followed: Followed,
    from?: TerminalSnapshot,
  ): StatusFollower {
    return this.options.followStatus((status) => {
      if (!this.runs(merge) || merge.followed !== followed) return
      merge.status = status
      this.act(merge)
    }, from)
  }

  /**
   * Once the merge's agent is at rest: sends it the request, unless it has it
   * already; then tries to delete the worktree.
   */
  private act(merge: RunningMerge): void {
    if (!atRest(merge.status) || merge.followed?.follower == null) return
    if (merge.request !== null) void this.send(merge)
    else void this.tryDeletion(merge)
  }

  /** Sends the request to the followed session, one sending at a time. */
  private async send(merge: RunningMerge): Promise<void> {
    const followed = merge.followed
    if (merge.sending || merge.request === null || followed?.follower == null) return
    merge.sending = true
    try {
      await this.paste(merge, followed, merge.request, followed.follower)
    } catch (error) {
      console.error('Could not send the merge to the session', followed.sessionId, error)
    } finally {
      merge.sending = false
    }
    // Another session took over meanwhile, which may have come to rest.
    if (this.runs(merge) && merge.followed !== followed) this.act(merge)
  }

  /**
   * Pastes the request into a session, unless it was pasted already, and
   * presses Enter a moment later, unless its agent then asks the user
   * something.
   */
  private async paste(
    merge: RunningMerge,
    followed: Followed,
    request: string,
    follower: StatusFollower,
  ): Promise<void> {
    if (!merge.pasted) {
      this.options.write(followed.sessionId, pastedRequest(request, follower.bracketedPaste()))
      merge.pasted = true
      await delay(this.options.enterDelayMs ?? ENTER_DELAY_MS)
      if (!this.runs(merge) || merge.followed !== followed) return
    }
    // Pressed once it is at rest again.
    if (merge.status === 'blocked') return
    this.options.write(followed.sessionId, '\r')
    merge.request = null
    merge.pasted = false
  }

  /**
   * Deletes the worktree unless that would lose work; tried again when asked
   * again meanwhile, while its agent is at rest.
   */
  private async tryDeletion(merge: RunningMerge): Promise<void> {
    if (merge.deleting) {
      merge.deleteAgain = true
      return
    }
    merge.deleting = true
    try {
      do {
        merge.deleteAgain = false
        const deleted = await this.options.deleteWorktree(merge.projectRoot, merge.worktreePath)
        if (deleted.ok) {
          this.end(merge)
          if (merge.issueId !== null) this.options.completeIssue(merge.issueId)
          return
        }
        // Not merged yet, or not all committed: tried again after the agent's next stop.
        if (deleted.reason === 'loses-work') continue
        // The user deletes it.
        if (deleted.reason === 'busy') return
        this.end(merge)
        this.options.deletionFailed(merge.projectRoot, merge.worktreePath, deleted.message)
        return
      } while (merge.deleteAgain && this.runs(merge) && atRest(merge.status))
    } catch (error) {
      console.error('Could not delete the merged worktree', merge.worktreePath, error)
    } finally {
      merge.deleting = false
    }
  }
}

/**
 * Follows what the program of a session reports of its status, as its light
 * does, in a terminal of its own, which shows nothing and answers nothing:
 * the session's own terminals answer its questions. Going on from a
 * snapshot, it takes in the screen and the modes the program set, and what
 * its programs reported up to it.
 */
export function followProgramStatus(
  changed: (status: ProgramState | null) => void,
  from?: TerminalSnapshot,
): StatusFollower {
  const terminal = new Terminal({ cols: 80, rows: 24, scrollback: 0, allowProposedApi: true })
  /**
   * When each chunk written that the terminal has not read yet came, in
   * milliseconds since the Unix epoch: the first is the one it reads.
   */
  const arrivals: number[] = []
  const watch = watchProgramStatus(terminal, changed, {
    arrivedAt: () => arrivals[0] ?? Date.now(),
  })
  if (from !== undefined) {
    // The snapshot's screen holds no reports, which are taken over instead.
    if (from.programStatus !== undefined) watch.takeOver(from.programStatus)
    terminal.write(from.snapshot)
    terminal.write(from.tail)
  }
  return {
    write: (data) => {
      arrivals.push(Date.now())
      // xterm.js reads chunks in order, each whole, and calls back after each.
      terminal.write(data, () => arrivals.shift())
    },
    agentRested: (stoppedAt) => terminal.write('', () => watch.agentRested(stoppedAt)),
    bracketedPaste: () => terminal.modes.bracketedPasteMode,
    flushed: () => new Promise((resolve) => terminal.write('', resolve)),
    dispose: () => terminal.dispose(),
  }
}
