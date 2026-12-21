import { stopsAtRest, type HookEventReport } from '../../../src/shared/hoot-cli'
import {
  afterProgramStatus,
  parseProgramStatusReport,
  ProgramStatusRecords,
  type KeptProgramStatus,
} from '../../../src/shared/program-status'
import {
  afterHookEvent,
  afterTitle,
  type StateChange,
  type StateSource,
} from '../../../src/renderer/lib/session-state'
import type { ToolId } from '../../../src/shared/tools'
import { OutputScanner } from './output-scanner'

/** What a session's light and name come from, as a window's terminal follows it (see `StateSource`). */
export type SessionSignals = Pick<
  StateSource,
  'title' | 'workingSince' | 'attention' | 'turns' | 'failure' | 'programStatus' | 'unread'
>

export const NO_SIGNALS: SessionSignals = {
  title: '',
  workingSince: null,
  attention: null,
  turns: [],
  failure: null,
  programStatus: null,
  unread: false,
}

/** What the computer kept of a session when the phone came to it (see the desktop's `SessionSnapshot`). */
export interface KeptSignals {
  title: string
  programStatus?: KeptProgramStatus
  unread?: boolean
  hookEvents?: HookEventReport[]
}

export interface WatchOptions {
  toolId: ToolId
  /** Whether the session runs, which hook events need. */
  status(): StateSource['status']
  /** Whether the phone shows the session now. */
  viewed(): boolean
  changed(signals: SessionSignals): void
}

/**
 * Follows a session's output for its light and title, as a window's
 * terminal does without showing it: the title its program sets, what its
 * programs report of their status, and its hooks' events, from what the
 * computer kept of them on.
 */
export class SessionWatch {
  signals: SessionSignals = NO_SIGNALS
  private readonly records = new ProgramStatusRecords()
  /** The program that had the terminal's foreground first, its shell (see `ProgramStatusWatch`). */
  private shell: string | null = null
  private arrivedAt = 0
  private readonly scanner = new OutputScanner({
    osc: (ident, text) => this.osc(ident, text),
    reset: () => {
      this.records.clear()
      this.statusChanged()
    },
  })

  constructor(
    private readonly options: WatchOptions,
    kept: KeptSignals | null,
  ) {
    if (kept === null) return
    this.records.replace(kept.programStatus?.records ?? [])
    this.shell = kept.programStatus?.shell ?? null
    this.signals = {
      ...NO_SIGNALS,
      title: kept.title,
      programStatus: this.records.status,
      unread: kept.unread ?? false,
    }
    for (const report of kept.hookEvents ?? []) this.hookEvent(report)
  }

  /** Output of the session, which arrived just now. */
  write(data: string): void {
    this.arrivedAt = Date.now()
    this.scanner.write(data)
  }

  /** Which program has the terminal's foreground now: the shell's again ends what the last one did. */
  foregroundChanged(program: string): void {
    if (this.shell === null) this.shell = program
    else if (program === this.shell) {
      this.records.dropUnfinished()
      this.statusChanged()
    }
  }

  hookEvent(report: HookEventReport): void {
    if (stopsAtRest(report) && this.records.rest(report.startedAt)) this.statusChanged()
    this.update(afterHookEvent(this.source(), report))
  }

  /** The phone shows the session: what it finished has been seen. */
  seen(): void {
    if (this.signals.unread) this.update({ unread: false })
  }

  private source(): StateSource {
    return {
      ...this.signals,
      toolId: this.options.toolId,
      status: this.options.status(),
      exit: null,
    }
  }

  private osc(ident: number, text: string): void {
    if (ident !== 7501) {
      const change = afterTitle(this.source(), text, this.options.viewed(), this.arrivedAt)
      this.update({ ...change, title: text })
      return
    }
    // A question for the terminal, which the computer's answers.
    if (text.startsWith('?')) return
    const report = parseProgramStatusReport(text)
    if (report === null) return
    this.records.apply(report, this.arrivedAt)
    this.statusChanged()
  }

  private statusChanged(): void {
    this.update(afterProgramStatus(this.signals, this.records.status, this.options.viewed()))
  }

  private update(change: StateChange & { title?: string }): void {
    const keys = Object.keys(change) as (keyof SessionSignals)[]
    if (keys.every((key) => change[key] === this.signals[key])) return
    this.signals = { ...this.signals, ...change }
    this.options.changed(this.signals)
  }
}
