import os from 'node:os'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Terminal, type ITerminalAddon } from '@xterm/headless'
import {
  afterProgramStatus,
  watchProgramStatus,
  type ProgramLight,
  type ProgramStatusWatch,
} from '../shared/program-status'
import type { PtySessionSnapshot } from '../shared/pty-protocol'
import { windowsPtyFor } from '../shared/windows-pty'

/** Lines kept above the visible screen for scrolling back, matching the renderer. */
export const DAEMON_SCROLLBACK_LINES = 10_000

export interface TerminalScreenOptions {
  cols: number
  rows: number
  /**
   * Called when the headless terminal emits a reply to an in-band VT query
   * (such as cursor position or device attributes). The daemon forwards these
   * to the PTY only while no renderer client is attached.
   */
  onQueryReply?: (data: string) => void
  /** Called whenever the program sets a new terminal title. */
  onTitleChange?: (title: string) => void
  /**
   * Whether a window's terminal has the session now: it tells whether the
   * session's program finished something the user has not viewed (see
   * `noteUnread`). While none has it, no one views the session, and the
   * screen works that out from what the program reports.
   */
  windowHasIt?: () => boolean
}

/**
 * Maintains a headless xterm.js state machine for one PTY session so the
 * daemon can serialize the exact scrollback, visible screen, alternate buffer,
 * modes, and cursor position whenever Hoot reconnects, together with what the
 * session's light shows of what its programs report of their status.
 */
export class TerminalScreen {
  private readonly terminal: Terminal
  private readonly serializer: SerializeAddon
  private readonly programStatus: ProgramStatusWatch
  private light: ProgramLight = { programStatus: null, unread: false }
  private title = ''
  /** The sequence number of the last chunk written. */
  private seq = 0
  /**
   * The chunks written that the terminal has not parsed yet, oldest first,
   * with when each was written, in milliseconds since the Unix epoch: the
   * first is the one it parses.
   */
  private readonly unparsed: Array<{ seq: number; data: string; writtenAt: number }> = []
  /**
   * How many changes wait for the terminal to parse what was written before
   * them: foreground changes, and news that the program's agent is at rest.
   */
  private waitingChanges = 0
  private flushWaiters: Array<() => void> = []
  private disposed = false

  constructor(options: TerminalScreenOptions) {
    const windowsPty = windowsPtyFor(process.platform, os.release())
    this.terminal = new Terminal({
      allowProposedApi: true,
      cols: options.cols,
      rows: options.rows,
      scrollback: DAEMON_SCROLLBACK_LINES,
      ...(windowsPty ? { windowsPty } : {}),
    })
    this.serializer = new SerializeAddon()
    this.terminal.loadAddon(this.serializer as unknown as ITerminalAddon)
    this.terminal.onTitleChange((title) => {
      this.title = title
      options.onTitleChange?.(title)
    })
    if (options.onQueryReply) {
      const reply = options.onQueryReply
      this.terminal.onData((data) => reply(data))
    }
    this.programStatus = watchProgramStatus(
      this.terminal,
      (status) => {
        this.light = options.windowHasIt?.()
          ? { ...this.light, programStatus: status }
          : { ...this.light, ...afterProgramStatus(this.light, status, false) }
      },
      { arrivedAt: () => this.unparsed[0]?.writtenAt ?? Date.now() },
    )
  }

  get currentTitle(): string {
    return this.title
  }

  get cols(): number {
    return this.terminal.cols
  }

  get rows(): number {
    return this.terminal.rows
  }

  get currentSeq(): number {
    return this.seq
  }

  /**
   * Feeds a chunk of raw PTY output into the headless terminal and returns its
   * monotonic sequence number.
   */
  write(data: string): number {
    this.seq += 1
    if (this.disposed) return this.seq
    const chunk = { seq: this.seq, data, writtenAt: Date.now() }
    this.unparsed.push(chunk)
    // xterm.js parses chunks in order, each whole, and calls back after each.
    this.terminal.write(data, () => {
      if (this.unparsed[0] === chunk) this.unparsed.shift()
      this.settle()
    })
    return this.seq
  }

  /** Lets the snapshots that wait go on once nothing written waits to be parsed. */
  private settle(): void {
    if (this.unparsed.length > 0 || this.waitingChanges > 0) return
    for (const resolve of this.flushWaiters.splice(0)) resolve()
  }

  /**
   * Takes in which program has the terminal's foreground now (see
   * `ProgramStatusWatch.foregroundChanged`), once the terminal has read what
   * was written before: a program that ended may have reported what it
   * finished last.
   */
  foregroundChanged(program: string): void {
    this.afterParsed(() => this.programStatus.foregroundChanged(program))
  }

  /**
   * Takes in that the program's own agent ended its turn at `stoppedAt` and
   * is at rest, while it still reports that it works (see
   * `ProgramStatusWatch.agentRested`), once the terminal has read what was
   * written before.
   */
  agentRested(stoppedAt: number): void {
    this.afterParsed(() => this.programStatus.agentRested(stoppedAt))
  }

  /** Does `change` once the terminal has parsed what was written before, which snapshots wait for. */
  private afterParsed(change: () => void): void {
    if (this.disposed) return
    this.waitingChanges += 1
    this.terminal.write('', () => {
      this.waitingChanges -= 1
      if (!this.disposed) change()
      this.settle()
    })
  }

  /** Notes what the window that has the session shows of whether its program finished something unseen. */
  noteUnread(unread: boolean): void {
    this.light = { ...this.light, unread }
  }

  resize(cols: number, rows: number): void {
    if (this.disposed) return
    try {
      this.terminal.resize(cols, rows)
    } catch {
      // Ignore out-of-range dimensions during teardown.
    }
  }

  /**
   * Waits up to `waitMs` for queued writes to be parsed by the headless
   * terminal, then returns its serialized state together with the raw chunks
   * it has not parsed yet, which together hold every chunk up to `seq`.
   */
  async snapshot(waitMs = 250): Promise<PtySessionSnapshot> {
    if (!this.disposed) {
      // Capped, so that the call settles promptly while output streams on;
      // what is still unparsed then goes in the tail.
      const deadline = Date.now() + waitMs
      while ((this.unparsed.length > 0 || this.waitingChanges > 0) && Date.now() < deadline) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, Math.max(1, deadline - Date.now()))
          this.flushWaiters.push(() => {
            clearTimeout(timer)
            resolve()
          })
        })
      }
    }
    // Serialized between two chunks, never inside one, and in the same task
    // as the tail and what the programs reported are read, so that they all
    // meet exactly.
    const serialized = this.disposed
      ? ''
      : this.serializer.serialize({
          scrollback: DAEMON_SCROLLBACK_LINES,
          excludeModes: false,
          excludeAltBuffer: false,
        })
    return {
      snapshot: serialized,
      tail: this.disposed ? '' : this.unparsed.map((chunk) => chunk.data).join(''),
      cols: this.terminal.cols,
      rows: this.terminal.rows,
      title: this.title,
      seq: this.seq,
      programStatus: this.programStatus.kept(),
      unread: this.light.unread,
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.unparsed.length = 0
    for (const resolve of this.flushWaiters.splice(0)) resolve()
    this.serializer.dispose()
    this.terminal.dispose()
  }
}
