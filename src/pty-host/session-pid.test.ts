import { spawn, type IPty } from 'node-pty'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CONPTY_OPTIONS } from './conpty'
import { endWindowsSession } from './end-windows-session'
import { watchSessionPid } from './session-pid'

function fakePty(initialPid: number) {
  let pid = initialPid
  const listeners = new Set<(data: string) => void>()
  const pty = {
    get pid() {
      return pid
    },
    onData: (listener: (data: string) => void) => {
      listeners.add(listener)
      return { dispose: () => listeners.delete(listener) }
    },
  } as unknown as IPty
  return {
    pty,
    setPid: (next: number) => {
      pid = next
    },
    emitData: (chunk: string) => {
      for (const listener of listeners) listener(chunk)
    },
    listenerCount: () => listeners.size,
  }
}

describe('watchSessionPid', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reports immediately when the pid is already known', () => {
    const { pty, listenerCount } = fakePty(1234)
    const reported: number[] = []
    const stop = watchSessionPid(pty, (pid) => reported.push(pid))
    expect(reported).toEqual([1234])
    expect(listenerCount()).toBe(0)
    stop()
  })

  it('reports once on data when the pid becomes known, and cleans up', () => {
    vi.useFakeTimers()
    const { pty, setPid, emitData, listenerCount } = fakePty(0)
    const reported: number[] = []
    watchSessionPid(pty, (pid) => reported.push(pid))
    expect(reported).toEqual([])
    expect(listenerCount()).toBe(1)

    emitData('early')
    expect(reported).toEqual([])

    setPid(5678)
    emitData('ready')
    expect(reported).toEqual([5678])
    expect(listenerCount()).toBe(0)

    vi.advanceTimersByTime(100)
    expect(reported).toEqual([5678])
  })

  it('reports via polling even when the process writes no output', () => {
    vi.useFakeTimers()
    const { pty, setPid, listenerCount } = fakePty(0)
    const reported: number[] = []
    watchSessionPid(pty, (pid) => reported.push(pid))

    vi.advanceTimersByTime(25)
    expect(reported).toEqual([])

    setPid(9100)
    vi.advanceTimersByTime(25)
    expect(reported).toEqual([9100])
    expect(listenerCount()).toBe(0)
  })

  it('stops watching without reporting when cancelled before the pid arrives', () => {
    vi.useFakeTimers()
    const { pty, setPid, emitData, listenerCount } = fakePty(0)
    const reported: number[] = []
    const stop = watchSessionPid(pty, (pid) => reported.push(pid))
    stop()
    expect(listenerCount()).toBe(0)

    setPid(4321)
    emitData('late')
    vi.advanceTimersByTime(100)
    expect(reported).toEqual([])
  })
})

describe.runIf(process.platform === 'win32')('watchSessionPid on Windows ConPTY', () => {
  it('learns the real pid of a node-pty session started with ConPTY', async () => {
    const session = spawn(
      process.execPath,
      ['-e', "console.log('pid=' + process.pid); setInterval(() => {}, 1000)"],
      { cols: 80, rows: 24, ...CONPTY_OPTIONS },
    )
    let output = ''
    session.onData((data) => {
      output += data
      if (data.includes('\x1b[c')) session.write('\x1b[?1;2c')
    })
    const exited = new Promise((resolve) => session.onExit(resolve))
    let reportedPid = 0
    const stop = watchSessionPid(session, (pid) => {
      reportedPid = pid
    })
    try {
      await expect.poll(() => reportedPid, { timeout: 10_000 }).toBeGreaterThan(0)
      await expect
        .poll(() => Number(/pid=(\d+)/.exec(output)?.[1] ?? 0), { timeout: 10_000 })
        .toBe(reportedPid)
    } finally {
      stop()
      await endWindowsSession(session)
      await exited
    }
  }, 20_000)
})
