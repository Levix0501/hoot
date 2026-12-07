import { describe, expect, it } from 'vitest'
import type { ProcessRow } from './process-table'
import { summarizeUsage, systemMemory, UsageSampler, type UsageRoots } from './usage-sampler'

const MB = 1_024 ** 2

/** A process with `memory` in MB and `cpuTime` in milliseconds. */
const row = (pid: number, ppid: number, memory: number, cpuTime = 0): ProcessRow => ({
  pid,
  ppid,
  memory: memory * MB,
  cpuTime,
})

/**
 * Hoot's main process 10, its window 11, its pty host 12 with two sessions,
 * 20 (whose agent 21 runs a tool 22) and 30, an OpenCode server 40 with a
 * child 41, a `git` 13 Hoot runs, and processes that are not Hoot's.
 */
const ROWS: ProcessRow[] = [
  row(1, 0, 50),
  row(10, 1, 100, 1_000),
  row(11, 10, 300, 2_000),
  row(12, 10, 40, 500),
  row(20, 12, 5, 100),
  row(21, 20, 250, 4_000),
  row(22, 21, 30, 200),
  row(30, 12, 6, 50),
  row(40, 10, 200, 3_000),
  row(41, 40, 20, 100),
  row(13, 10, 10, 10),
  row(99, 1, 900, 9_000),
]

const ROOTS: UsageRoots = {
  app: 10,
  sessions: [
    { id: 's1', pid: 20 },
    { id: 's2', pid: 30 },
  ],
  openCode: [40],
}

describe('summarizeUsage', () => {
  it("counts each session's process with those it started, the OpenCode servers' likewise, and the rest of what Hoot runs as Hoot's", () => {
    const usage = summarizeUsage(ROWS, ROOTS, null, 1_000, 100)
    expect(usage.sessions).toEqual({
      s1: { memory: 285 * MB, cpu: null },
      s2: { memory: 6 * MB, cpu: null },
    })
    expect(usage.openCode).toEqual({ memory: 220 * MB, cpu: null })
    // The main process, the window, the pty host and git; not the processes of others.
    expect(usage.app).toEqual({ memory: 450 * MB, cpu: null })
  })

  it('tells the processor time used since the previous look, as a share of the time since', () => {
    const previous = {
      at: 1_000,
      cpuTimes: new Map(ROWS.map((entry) => [entry.pid, entry.cpuTime])),
    }
    const later = ROWS.map((entry) =>
      entry.pid === 21
        ? { ...entry, cpuTime: entry.cpuTime + 1_500 }
        : entry.pid === 11
          ? { ...entry, cpuTime: entry.cpuTime + 100 }
          : entry,
    )
    // A tool session 30 started since, which has used 250 ms.
    later.push(row(31, 30, 8, 250))
    const usage = summarizeUsage(later, ROOTS, previous, 2_000, 100)
    expect(usage.sessions.s1!.cpu).toBeCloseTo(150)
    expect(usage.sessions.s2).toEqual({ memory: 14 * MB, cpu: 25 })
    expect(usage.app.cpu).toBeCloseTo(10)
    expect(usage.openCode!.cpu).toBe(0)
    // As a share of the whole processor of 4 cores, as on Windows.
    expect(summarizeUsage(later, ROOTS, previous, 2_000, 25).sessions.s1!.cpu).toBeCloseTo(37.5)
  })

  it('takes a process whose processor time went back for a new one that took the id', () => {
    const previous = { at: 0, cpuTimes: new Map([[20, 5_000]]) }
    const usage = summarizeUsage(
      [row(10, 1, 10), row(20, 10, 10, 300)],
      { app: 10, sessions: [{ id: 's1', pid: 20 }], openCode: [] },
      previous,
      1_000,
      100,
    )
    expect(usage.sessions.s1!.cpu).toBeCloseTo(30)
  })

  it('leaves out sessions whose process it did not find, and OpenCode servers while none runs', () => {
    const usage = summarizeUsage(
      [row(10, 1, 10)],
      { app: 10, sessions: [{ id: 's1', pid: 20 }], openCode: [40] },
      null,
      0,
      100,
    )
    expect(usage.sessions).toEqual({})
    expect(usage.openCode).toBeNull()
    expect(usage.app.memory).toBe(10 * MB)
  })

  it('counts each process once, also where the parents it is told run in circles', () => {
    // On Windows a process's parent may have ended, and its id gone to another process.
    const usage = summarizeUsage(
      [row(10, 12, 10), row(11, 10, 20), row(12, 11, 30), row(0, 0, 1)],
      { app: 10, sessions: [{ id: 's1', pid: 11 }], openCode: [] },
      null,
      0,
      100,
    )
    expect(usage.sessions.s1!.memory).toBe(60 * MB)
    expect(usage.app.memory).toBe(0)
  })

  it('ignores non-positive pids so a pending Windows session cannot match PID 0', () => {
    const usage = summarizeUsage(
      [row(0, 0, 1, 90_000), row(4, 0, 400, 100), row(10, 1, 50, 10)],
      { app: 10, sessions: [{ id: 's1', pid: 0 }], openCode: [0] },
      null,
      0,
      100,
    )
    expect(usage.sessions).toEqual({})
    expect(usage.openCode).toBeNull()
    expect(usage.app.memory).toBe(50 * MB)
  })
})

describe('systemMemory', () => {
  it('counts what macOS can take back at once as free, as Activity Monitor does, and is in bytes', () => {
    const info = {
      total: 24 * 1_024 ** 2,
      free: 1_024 ** 2,
      fileBacked: 4 * 1_024 ** 2,
      purgeable: 1_024,
    }
    expect(systemMemory(info, 'darwin')).toEqual({
      total: 24 * 1_024 ** 3,
      used: (19 * 1_024 ** 2 - 1_024) * 1_024,
    })
    expect(systemMemory({ total: 16 * 1_024 ** 2, free: 6 * 1_024 ** 2 }, 'win32')).toEqual({
      total: 16 * 1_024 ** 3,
      used: 10 * 1_024 ** 3,
    })
    expect(systemMemory({ ...info, free: 25 * 1_024 ** 2 }, 'darwin').used).toBe(0)
  })
})

/** A sampler whose reader gives `reads` in turn, on a clock that moves as `wait` says. */
function makeSampler(reads: Array<ProcessRow[] | null>) {
  let now = 10_000
  let calls = 0
  const sampler = new UsageSampler({
    readProcesses: async () => {
      calls += 1
      return reads.shift() ?? null
    },
    appPid: 10,
    sessions: () => [{ id: 's1', pid: 20 }],
    openCodePids: () => [],
    systemMemory: () => ({ total: 8, used: 4 }),
    cpuPercent: 100,
    now: () => now,
  })
  return {
    sampler,
    calls: () => calls,
    wait: (ms: number) => {
      now += ms
    },
  }
}

describe('UsageSampler', () => {
  it('compares each look with the previous one, and gives the last one again for a look asked for within a second', async () => {
    const first = [row(10, 1, 100, 1_000), row(20, 10, 50, 0)]
    const second = [row(10, 1, 100, 1_200), row(20, 10, 60, 2_000)]
    const { sampler, calls, wait } = makeSampler([first, second])
    const one = await sampler.sample()
    expect(one).toEqual({
      sessions: { s1: { memory: 50 * MB, cpu: null } },
      app: { memory: 100 * MB, cpu: null },
      openCode: null,
      system: { total: 8, used: 4 },
    })
    wait(500)
    expect(await sampler.sample()).toBe(one)
    expect(calls()).toBe(1)
    wait(1_500)
    const two = await sampler.sample()
    expect(two!.sessions.s1).toEqual({ memory: 60 * MB, cpu: 100 })
    expect(two!.app.cpu).toBeCloseTo(10)
  })

  it('takes one look for the looks asked for while it is under way, and none where it cannot look', async () => {
    const { sampler, calls } = makeSampler([null])
    const [one, two] = await Promise.all([sampler.sample(), sampler.sample()])
    expect(one).toBeNull()
    expect(two).toBeNull()
    expect(calls()).toBe(1)
  })
})
