import childProcess, { ChildProcess } from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'

/**
 * Has every program this process starts run without a window on Windows,
 * which the skills program does not ask for: Hoot's executable has no console
 * there, so that Git, a console program, would open one each time it runs.
 */
export function hideWindows(): void {
  // Every function that starts a program goes through this method…
  const starts = ChildProcess.prototype as unknown as { spawn(options: object): unknown }
  const { spawn } = starts
  starts.spawn = function (options) {
    return spawn.call(this, { ...options, windowsHide: true })
  }
  // …but for those that wait for it to end.
  const { execFileSync } = childProcess
  childProcess.execFileSync = ((file: string, args: string[], options: object) =>
    execFileSync(file, args, { ...options, windowsHide: true })) as typeof execFileSync
  syncBuiltinESMExports()
}
