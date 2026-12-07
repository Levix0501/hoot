import type { IPty } from 'node-pty'

/** How often the pty host checks for the pid node-pty learns asynchronously on Windows. */
const PID_POLL_MS = 25

/**
 * Watches a session whose `spawn` returned `0` until node-pty knows its real
 * process id, and calls `report` once with it. On Windows, node-pty connects
 * ConPTY from a worker thread after `spawn` returns, so `child.pid` starts at
 * `0` and updates once the output pipe connects. Returns what stops watching,
 * as when the session exits before its process starts.
 */
export function watchSessionPid(child: IPty, report: (pid: number) => void): () => void {
  if (child.pid > 0) {
    report(child.pid)
    return () => {}
  }
  let done = false
  const stop = (): void => {
    if (done) return
    done = true
    clearInterval(poll)
    data.dispose()
  }
  const check = (): void => {
    if (done || child.pid <= 0) return
    const pid = child.pid
    stop()
    report(pid)
  }
  const data = child.onData(check)
  const poll = setInterval(check, PID_POLL_MS)
  return stop
}
