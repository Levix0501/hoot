import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { writeNodeScript } from '../tools/test-support'
import {
  parseCpuTime,
  parsePsOutput,
  parseWindowsOutput,
  processReader,
  WindowsProcesses,
  withoutSubtree,
  type ProcessReader,
} from './process-table'

describe('parseCpuTime', () => {
  it("reads macOS's minutes and hundredths of a second, and hours and days", () => {
    expect(parseCpuTime('0:42.51')).toBe(42_510)
    expect(parseCpuTime('434:23.77')).toBe(26_063_770)
    expect(parseCpuTime('12:34:56')).toBe(45_296_000)
    expect(parseCpuTime('1-02:03:04')).toBe(93_784_000)
    expect(parseCpuTime('42')).toBeNull()
    expect(parseCpuTime('1:2:3:4')).toBeNull()
    expect(parseCpuTime('-')).toBeNull()
  })
})

describe('parsePsOutput', () => {
  it('reads each process, its memory in KiB, and skips what is no process', () => {
    const output = [
      '    1     0  20016 434:23.77',
      '  553     1  27840   0:00.05',
      'garbage',
      '  554     1     -   0:00.05',
      '',
    ].join('\n')
    expect(parsePsOutput(output)).toEqual([
      { pid: 1, ppid: 0, memory: 20_016 * 1_024, cpuTime: 26_063_770 },
      { pid: 553, ppid: 1, memory: 27_840 * 1_024, cpuTime: 50 },
    ])
  })
})

describe('parseWindowsOutput', () => {
  it('reads each process, its processor time in 100 ns, and skips what is no process', () => {
    const output = [
      'PS C:\\> ',
      '0 0 8192 1234560000',
      '4 0 155648 ',
      '612 4 1155072 3125000',
      'x',
    ].join('\r\n')
    expect(parseWindowsOutput(output)).toEqual([
      { pid: 0, ppid: 0, memory: 8_192, cpuTime: 123_456 },
      { pid: 4, ppid: 0, memory: 155_648, cpuTime: 0 },
      { pid: 612, ppid: 4, memory: 1_155_072, cpuTime: 312.5 },
    ])
  })
})

describe('withoutSubtree', () => {
  it('removes the root process and its descendants while keeping unrelated processes', () => {
    const rows = [
      { pid: 10, ppid: 1, memory: 100, cpuTime: 1 },
      { pid: 20, ppid: 10, memory: 200, cpuTime: 2 },
      { pid: 21, ppid: 20, memory: 30, cpuTime: 3 },
      { pid: 22, ppid: 21, memory: 40, cpuTime: 4 },
      { pid: 30, ppid: 10, memory: 50, cpuTime: 5 },
    ]
    expect(withoutSubtree(rows, 20)).toEqual([
      { pid: 10, ppid: 1, memory: 100, cpuTime: 1 },
      { pid: 30, ppid: 10, memory: 50, cpuTime: 5 },
    ])
    expect(withoutSubtree(rows, undefined)).toEqual(rows)
    expect(withoutSubtree(rows, 0)).toEqual(rows)
  })

  it('handles parent cycles safely', () => {
    const rows = [
      { pid: 20, ppid: 21, memory: 10, cpuTime: 0 },
      { pid: 21, ppid: 20, memory: 20, cpuTime: 0 },
      { pid: 30, ppid: 1, memory: 30, cpuTime: 0 },
    ]
    expect(withoutSubtree(rows, 20)).toEqual([{ pid: 30, ppid: 1, memory: 30, cpuTime: 0 }])
  })
})

describe('processReader', () => {
  let reader: ProcessReader | null = null

  afterEach(() => {
    reader?.dispose()
    reader = null
  })

  // Windows PowerShell's look, for real, on Windows.
  it.runIf(process.platform === 'darwin' || process.platform === 'win32')(
    'finds the processes, with their parents, memory and processor time',
    async () => {
      reader = processReader(process.platform)
      const rows = await reader.read()
      const own = rows?.find((entry) => entry.pid === process.pid)
      expect(own).toMatchObject({ pid: process.pid, ppid: process.ppid })
      expect(own!.memory).toBeGreaterThan(1_024 ** 2)
      expect(own!.cpuTime).toBeGreaterThan(0)
      // Leaves out the reader's own ps / PowerShell child process.
      expect(rows?.some((entry) => entry.ppid === process.pid)).toBe(false)
      // Again, in the same PowerShell on Windows.
      expect((await reader.read())?.some((entry) => entry.pid === process.pid)).toBe(true)
    },
    60_000,
  )

  it.runIf(process.platform === 'win32')(
    'omits Windows PID 0 (System Idle Process / _Total)',
    async () => {
      reader = processReader('win32')
      const rows = await reader.read()
      expect(rows).not.toBeNull()
      expect(rows!.some((entry) => entry.pid === 0)).toBe(false)
    },
    60_000,
  )
})

// A stand-in PowerShell is a script, which Windows does not run as a program.
describe.skipIf(process.platform === 'win32')('WindowsProcesses', () => {
  let root: string
  let reader: WindowsProcesses | null

  /**
   * A stand-in for Windows PowerShell, which answers each line it reads, as
   * the look does: itself, a child console host, an observed process carrying
   * its pid offset by 200000 (not its child) and the number of the line in
   * memory, and the end line. With `SILENT`, it answers nothing.
   */
  const POWERSHELL = `let lines = 0
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  for (const line of chunk.split('\\n').slice(0, -1)) {
    lines += 1
    if (process.env.SILENT) continue
    const child = process.pid + 100000
    const observed = process.pid + 200000
    process.stdout.write(
      'PS> \\n' +
        process.pid + ' 1 50000 10000\\n' +
        child + ' ' + process.pid + ' 8000 1000\\n' +
        observed + ' 1 ' + lines * 1024 + ' 10000\\n' +
        'hoot-processes-end\\n',
    )
  }
})
`

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-processes-'))
    reader = null
  })

  afterEach(async () => {
    reader?.dispose()
    await removeTestFolder(root)
  })

  function make(options: { silent?: boolean; idleMs?: number } = {}): WindowsProcesses {
    const powerShell = path.join(root, options.silent ? 'silent' : 'powershell')
    writeNodeScript(
      powerShell,
      options.silent ? `process.env.SILENT = '1'\n${POWERSHELL}` : POWERSHELL,
    )
    reader = new WindowsProcesses({
      powerShell,
      idleMs: options.idleMs,
      timeoutMs: options.silent ? 300 : 10_000,
    })
    return reader
  }

  it('keeps one PowerShell for its looks, excludes itself and its children, and asks once for concurrent looks', async () => {
    const processes = make()
    const [one, two] = await Promise.all([processes.read(), processes.read()])
    expect(one).toBe(two)
    const observed = one![0]!.pid
    expect(one).toEqual([{ pid: observed, ppid: 1, memory: 1_024, cpuTime: 1 }])
    expect(await processes.read()).toEqual([{ pid: observed, ppid: 1, memory: 2_048, cpuTime: 1 }])
  })

  it('ends PowerShell after a while without looks, and starts another for the next one', async () => {
    const processes = make({ idleMs: 100 })
    const observed = (await processes.read())![0]!.pid
    const psPid = observed - 200_000
    await expect.poll(() => alive(psPid)).toBe(false)
    const next = await processes.read()
    expect(next![0]!.pid).not.toBe(observed)
  })

  it('ends PowerShell as Hoot quits, and starts none after', async () => {
    const processes = make()
    const observed = (await processes.read())![0]!.pid
    const psPid = observed - 200_000
    processes.dispose()
    await expect.poll(() => alive(psPid)).toBe(false)
    expect(await processes.read()).toBeNull()
  })

  it('gives up a look that takes too long, and does not start PowerShell again for a while', async () => {
    const processes = make({ silent: true })
    expect(await processes.read()).toBeNull()
    expect(await processes.read()).toBeNull()
  })
})

/** Whether a process runs. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
