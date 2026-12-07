import type { ProcessUsage, UsageSample } from '../../shared/usage'
import type { ProcessRow } from './process-table'

/** A running session, by its id and the id of its process. */
export interface SessionProcess {
  id: string
  pid: number
}

/** The processes a look sorts what it finds by. */
export interface UsageRoots {
  /** Hoot's main process, which every other process of Hoot's descends from. */
  app: number
  sessions: readonly SessionProcess[]
  /** The OpenCode servers Hoot runs. */
  openCode: readonly number[]
}

/** The previous look at the processes, to tell their use of the processor since. */
export interface PreviousLook {
  /** When it was taken, in milliseconds. */
  at: number
  /** The processor time each process had used, by its id. */
  cpuTimes: ReadonlyMap<number, number>
}

/**
 * What a look at the processes, taken at `at`, comes to for Hoot: each
 * session's process with the processes it started, and theirs; the same of
 * the OpenCode servers; and what else descends from Hoot's main process.
 * Their use of the processor is the processor time they used since the
 * previous look, as a share of the time since, times `cpuPercent`. A
 * process the previous look did not find started since, and has used all
 * of its processor time since.
 */
export function summarizeUsage(
  rows: readonly ProcessRow[],
  roots: UsageRoots,
  previous: PreviousLook | null,
  at: number,
  cpuPercent: number,
): Omit<UsageSample, 'system'> {
  const byPid = new Map<number, ProcessRow>()
  const children = new Map<number, number[]>()
  for (const row of rows) {
    byPid.set(row.pid, row)
    if (row.ppid === row.pid) continue
    const siblings = children.get(row.ppid)
    if (siblings) siblings.push(row.pid)
    else children.set(row.ppid, [row.pid])
  }
  // Each process counts once, for the first tree it is found in.
  const taken = new Set<number>()
  const tree = (root: number): ProcessRow[] => {
    const found: ProcessRow[] = []
    const queue = [root]
    while (queue.length > 0) {
      const pid = queue.pop()!
      const row = byPid.get(pid)
      if (row === undefined || taken.has(pid)) continue
      taken.add(pid)
      found.push(row)
      queue.push(...(children.get(pid) ?? []))
    }
    return found
  }
  const elapsed = previous === null ? 0 : at - previous.at
  const usage = (found: readonly ProcessRow[]): ProcessUsage => {
    let memory = 0
    let cpuTime = 0
    for (const row of found) {
      memory += row.memory
      const before = previous?.cpuTimes.get(row.pid)
      // A process whose time went back is another one that took the id.
      cpuTime += before === undefined || row.cpuTime < before ? row.cpuTime : row.cpuTime - before
    }
    return { cpu: elapsed > 0 ? (cpuTime / elapsed) * cpuPercent : null, memory }
  }

  const sessions: Record<string, ProcessUsage> = {}
  for (const session of roots.sessions) {
    if (session.pid > 0 && byPid.has(session.pid)) sessions[session.id] = usage(tree(session.pid))
  }
  const servers = roots.openCode.flatMap((pid) => (pid > 0 ? tree(pid) : []))
  return {
    sessions,
    app: usage(tree(roots.app)),
    openCode: servers.length === 0 ? null : usage(servers),
  }
}

/**
 * The computer's memory, in bytes, from what Electron's
 * `process.getSystemMemoryInfo()` reports, in KiB: all of it, and how much
 * is in use. On macOS, the files the system keeps in RAM and the memory
 * apps marked as purgeable count as free, as Activity Monitor counts them:
 * the system gives them up as soon as anything needs the room.
 */
export function systemMemory(
  info: { total: number; free: number; fileBacked?: number; purgeable?: number },
  platform: NodeJS.Platform,
): UsageSample['system'] {
  const reclaimable = platform === 'darwin' ? (info.fileBacked ?? 0) + (info.purgeable ?? 0) : 0
  const used = Math.min(info.total, Math.max(0, info.total - info.free - reclaimable))
  return { total: info.total * 1_024, used: used * 1_024 }
}

export interface UsageSamplerOptions {
  /** Looks at the computer's processes; `null` when it could not. */
  readProcesses(): Promise<ProcessRow[] | null>
  /** Hoot's main process. */
  appPid: number
  /** The running sessions. */
  sessions(): readonly SessionProcess[]
  /** The processes of the OpenCode servers Hoot runs. */
  openCodePids(): readonly number[]
  /** The computer's memory (see `systemMemory`). */
  systemMemory(): UsageSample['system']
  /**
   * The percentage the share of processor time over time since the previous
   * look is multiplied by: 100 for a share of one core, as on macOS; 100
   * divided by the cores, for a share of the whole processor, as on Windows.
   */
  cpuPercent: number
  now?: () => number
}

/** How soon after a look the next one may be taken; one asked for sooner is the previous one. */
const MIN_INTERVAL_MS = 1_000

/**
 * Looks at what Hoot and its sessions use, as the window asks: which
 * processes are whose, what they hold in memory, and how much of the
 * processor they used since the previous look.
 */
export class UsageSampler {
  private previous: (PreviousLook & { sample: UsageSample }) | null = null
  private sampling: Promise<UsageSample | null> | null = null
  private readonly now: () => number

  constructor(private readonly options: UsageSamplerOptions) {
    this.now = options.now ?? Date.now
  }

  /** A look, `null` when the processes could not be looked at. */
  sample(): Promise<UsageSample | null> {
    const previous = this.previous
    if (previous !== null && this.now() - previous.at < MIN_INTERVAL_MS) {
      return Promise.resolve(previous.sample)
    }
    this.sampling ??= this.take().finally(() => {
      this.sampling = null
    })
    return this.sampling
  }

  private async take(): Promise<UsageSample | null> {
    const rows = await this.options.readProcesses()
    if (rows === null) return null
    const at = this.now()
    const sample: UsageSample = {
      ...summarizeUsage(
        rows,
        {
          app: this.options.appPid,
          sessions: this.options.sessions(),
          openCode: this.options.openCodePids(),
        },
        this.previous,
        at,
        this.options.cpuPercent,
      ),
      system: this.options.systemMemory(),
    }
    this.previous = { at, cpuTimes: new Map(rows.map((row) => [row.pid, row.cpuTime])), sample }
    return sample
  }
}
