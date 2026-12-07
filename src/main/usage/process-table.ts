import { execFile, spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'

/** A process, as a look at the computer's processes finds it. */
export interface ProcessRow {
  pid: number
  /**
   * The process that started it. On Windows it may have ended since, and its
   * id gone to another process.
   */
  ppid: number
  /** The memory it holds in RAM, in bytes. */
  memory: number
  /** The processor time it has used so far, in milliseconds. */
  cpuTime: number
}

/** Looks at the computer's processes; `null` when it could not. */
export interface ProcessReader {
  read(): Promise<ProcessRow[] | null>
  /** Ends what it keeps running for its looks, as Hoot quits. */
  dispose(): void
}

/**
 * The processor time `ps` reports, `[dd-][hh:]mm:ss[.cc]`, in milliseconds:
 * macOS's has minutes and hundredths of a second; `null` for anything else.
 */
export function parseCpuTime(text: string): number | null {
  const match = /^(?:(\d+)-)?((?:\d+:){1,2}\d+(?:\.\d+)?)$/.exec(text)
  if (match === null) return null
  let seconds = 0
  for (const part of match[2]!.split(':')) seconds = seconds * 60 + Number(part)
  return Math.round((Number(match[1] ?? 0) * 86_400 + seconds) * 1_000)
}

/** The processes in the lines of `ps -axo pid=,ppid=,rss=,time=`, whose memory is in KiB. */
export function parsePsOutput(text: string): ProcessRow[] {
  const rows: ProcessRow[] = []
  for (const line of text.split('\n')) {
    const fields = line.trim().split(/\s+/)
    if (fields.length !== 4 || !fields.slice(0, 3).every((field) => /^\d+$/.test(field))) continue
    const cpuTime = parseCpuTime(fields[3]!)
    if (cpuTime === null) continue
    rows.push({
      pid: Number(fields[0]),
      ppid: Number(fields[1]),
      memory: Number(fields[2]) * 1_024,
      cpuTime,
    })
  }
  return rows
}

/**
 * Looks at the processes with `ps`, on macOS, and leaves out `ps` itself.
 * It takes about 10 ms.
 */
export function readProcessesWithPs(): Promise<ProcessRow[] | null> {
  return new Promise((resolve) => {
    const child = execFile(
      '/bin/ps',
      ['-axo', 'pid=,ppid=,rss=,time='],
      { env: { ...process.env, LC_ALL: 'C' }, timeout: 5_000, maxBuffer: 16 * 1_024 * 1_024 },
      (error, stdout) => {
        if (error) resolve(null)
        else resolve(parsePsOutput(stdout).filter((row) => row.pid !== child.pid))
      },
    )
  })
}

/** The line that ends each answer of the PowerShell that looks at the processes. */
const END_LINE = 'hoot-processes-end'

/**
 * One look at the processes, for PowerShell, on one line: a line for each
 * process, with its id, its parent's id, its private working set in bytes
 * (matching Task Manager's Memory column, without counting Electron's shared
 * pages once per process) and the processor time it has used, in 100 ns
 * units; then the end line, also when the look failed. Falls back to
 * `Win32_Process` (working set) if performance counters are unavailable.
 * Windows has no `ps`, and the processes' parents are known to WMI, where
 * Windows PowerShell finds them: Get-Process tells them only from
 * PowerShell 7 on.
 */
const LOOK =
  '$l = $null; ' +
  'try { $l = foreach ($p in (Get-CimInstance -ClassName Win32_PerfRawData_PerfProc_Process -Property IDProcess,CreatingProcessID,WorkingSetPrivate,PercentProcessorTime -ErrorAction Stop)) { if ($p.IDProcess -gt 0) { "$($p.IDProcess) $($p.CreatingProcessID) $($p.WorkingSetPrivate) $($p.PercentProcessorTime)" } } } catch {}; ' +
  'if (-not $l) { try { $l = foreach ($p in (Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime -ErrorAction Stop)) { if ($p.ProcessId -gt 0) { "$($p.ProcessId) $($p.ParentProcessId) $($p.WorkingSetSize) $($p.KernelModeTime + $p.UserModeTime)" } } } catch {} }; ' +
  'if ($l) { [Console]::Out.Write(($l -join "`n") + "`n") }; ' +
  `[Console]::Out.Write("${END_LINE}\`n"); [Console]::Out.Flush()`

/**
 * `rows` without `rootPid` and every process descending from it, as when
 * leaving out Windows PowerShell and its console host from the look they take.
 */
export function withoutSubtree(
  rows: readonly ProcessRow[],
  rootPid: number | undefined,
): ProcessRow[] {
  if (rootPid === undefined || rootPid <= 0) return [...rows]
  const children = new Map<number, number[]>()
  for (const row of rows) {
    if (row.ppid === row.pid) continue
    const siblings = children.get(row.ppid)
    if (siblings) siblings.push(row.pid)
    else children.set(row.ppid, [row.pid])
  }
  const excluded = new Set<number>()
  const queue = [rootPid]
  while (queue.length > 0) {
    const pid = queue.pop()!
    if (excluded.has(pid)) continue
    excluded.add(pid)
    queue.push(...(children.get(pid) ?? []))
  }
  return rows.filter((row) => !excluded.has(row.pid))
}

/** The processes in the lines `LOOK` writes. */
export function parseWindowsOutput(text: string): ProcessRow[] {
  const rows: ProcessRow[] = []
  for (const line of text.split('\n')) {
    // A field PowerShell had nothing for is empty.
    const match = /^(\d+) (\d+) (\d*) (\d*)\r?$/.exec(line)
    if (match === null) continue
    rows.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      memory: Number(match[3] || 0),
      cpuTime: Number(match[4] || 0) / 10_000,
    })
  }
  return rows
}

export interface WindowsProcessesOptions {
  /** Windows PowerShell, by its full path. */
  powerShell?: string
  /** How long PowerShell runs on after its last look, for the next one. */
  idleMs?: number
  /** How long a look may take, PowerShell's start included, before it is given up. */
  timeoutMs?: number
  /** How long after a failed look PowerShell is not started again. */
  retryMs?: number
  now?: () => number
}

/** Windows PowerShell, by its full path, so that no program of that name elsewhere runs instead. */
function windowsPowerShell(): string {
  return path.win32.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  )
}

/**
 * Looks at the processes on Windows, in a Windows PowerShell that it starts
 * for the first look and keeps for the next ones, as starting PowerShell
 * takes longer than a look: it reads each look's command from its standard
 * input. PowerShell ends a minute after the last look, and as Hoot quits.
 */
export class WindowsProcesses implements ProcessReader {
  private child: ChildProcess | null = null
  /** What PowerShell wrote of the answer being waited for. */
  private output = ''
  private answer: ((text: string | null) => void) | null = null
  private looking: Promise<ProcessRow[] | null> | null = null
  private idleTimer: NodeJS.Timeout | null = null
  private failedAt = -Infinity
  /** Set as Hoot quits, after which no PowerShell starts. */
  private disposed = false
  private readonly now: () => number

  constructor(private readonly options: WindowsProcessesOptions = {}) {
    this.now = options.now ?? Date.now
  }

  /** One look at the processes; a look asked for while one is under way is that one. */
  read(): Promise<ProcessRow[] | null> {
    this.looking ??= this.look().finally(() => {
      this.looking = null
    })
    return this.looking
  }

  dispose(): void {
    this.disposed = true
    this.stop()
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = null
  }

  private async look(): Promise<ProcessRow[] | null> {
    const child = this.start()
    if (child === null) return null
    if (this.idleTimer) clearTimeout(this.idleTimer)
    const text = await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => this.stop(), this.options.timeoutMs ?? 15_000)
      this.answer = (answer) => {
        clearTimeout(timer)
        this.answer = null
        resolve(answer)
      }
      this.output = ''
      child.stdin?.write(`${LOOK}\n`)
    })
    const rows = text === null ? [] : withoutSubtree(parseWindowsOutput(text), child.pid)
    if (rows.length === 0) {
      this.failedAt = this.now()
      this.stop()
      return null
    }
    this.idleTimer = setTimeout(() => this.stop(), this.options.idleMs ?? 60_000)
    this.idleTimer.unref()
    return rows
  }

  /** The PowerShell that runs, else a new one; `null` when none can run now. */
  private start(): ChildProcess | null {
    if (this.child !== null) return this.child
    if (this.disposed || this.now() - this.failedAt < (this.options.retryMs ?? 60_000)) {
      return null
    }
    let child: ChildProcess
    try {
      child = spawn(
        this.options.powerShell ?? windowsPowerShell(),
        ['-NoLogo', '-NoProfile', '-InputFormat', 'Text', '-Command', '-'],
        { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
      )
    } catch {
      this.failedAt = this.now()
      return null
    }
    this.child = child
    // Writing to a PowerShell that has just ended fails here, and its end says so.
    child.stdin?.on('error', () => {})
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (this.child !== child) return
      this.output += chunk
      const end = this.output.indexOf(`${END_LINE}\n`)
      if (end === -1) return
      const text = this.output.slice(0, end)
      this.output = ''
      this.answer?.(text)
    })
    // One that ends by itself, or does not start, gives the look under way nothing.
    const ended = () => {
      if (this.child !== child) return
      this.child = null
      this.answer?.(null)
    }
    child.once('error', ended)
    child.once('exit', ended)
    return child
  }

  /** Ends PowerShell, which gives the look under way, if any, nothing. */
  private stop(): void {
    const child = this.child
    this.child = null
    this.answer?.(null)
    if (child === null) return
    child.stdin?.end()
    child.kill()
  }
}

/** Reads nothing, where Hoot does not look at the processes. */
const NO_PROCESSES: ProcessReader = { read: async () => null, dispose: () => {} }

/** How Hoot looks at the processes on `platform`: with `ps` on macOS, with PowerShell on Windows. */
export function processReader(platform: NodeJS.Platform): ProcessReader {
  if (platform === 'darwin') return { read: readProcessesWithPs, dispose: () => {} }
  if (platform === 'win32') return new WindowsProcesses()
  return NO_PROCESSES
}
