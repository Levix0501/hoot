/** What a group of processes uses of the computer. */
export interface ProcessUsage {
  /**
   * The share of the processor they used since the previous look, in
   * percent: of one core on macOS, as Activity Monitor counts it, and of the
   * whole processor on Windows, as Task Manager does; `null` for the first
   * look, which has none to compare with.
   */
  cpu: number | null
  /** The memory they hold in RAM, in bytes. */
  memory: number
}

/** A look at what Hoot and the sessions it runs use, and at the computer's memory. */
export interface UsageSample {
  /**
   * Each running session's process, together with the processes it started
   * and theirs, by the session's id.
   */
  sessions: Record<string, ProcessUsage>
  /**
   * Hoot's own processes: the window's, the main process, the one sessions'
   * terminals run in, and what they run besides sessions.
   */
  app: ProcessUsage
  /** The OpenCode servers Hoot runs for its OpenCode sessions; `null` while none runs. */
  openCode: ProcessUsage | null
  /** The computer's memory, in bytes: all of it, and how much is in use. */
  system: { total: number; used: number }
}

/**
 * The computer Hoot runs on, as the system names it for its user: This Mac
 * on macOS, This PC on Windows.
 */
export function thisComputerName(platform: string): string {
  if (platform === 'darwin') return 'This Mac'
  if (platform === 'win32') return 'This PC'
  return 'This computer'
}
