import { ChildProcess, execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, it, vi } from 'vitest'
import { hideWindows } from './hide-windows'

/** As the skills program has it, from before. */
const run = promisify(execFile)

it('has every program run without a window, and end as it did', async () => {
  const starts = ChildProcess.prototype as unknown as { spawn(options: object): unknown }
  const spawn = vi.spyOn(starts, 'spawn')
  hideWindows()

  expect((await run(process.execPath, ['-p', '1 + 1'])).stdout.trim()).toBe('2')
  await expect(run(process.execPath, ['-e', 'process.exit(3)'])).rejects.toMatchObject({ code: 3 })
  expect(spawn.mock.calls).toEqual([
    [expect.objectContaining({ windowsHide: true })],
    [expect.objectContaining({ windowsHide: true })],
  ])
  expect(execFileSync(process.execPath, ['-p', '1 + 1'], { encoding: 'utf8' }).trim()).toBe('2')
})
