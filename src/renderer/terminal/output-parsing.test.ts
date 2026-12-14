import { Terminal } from '@xterm/xterm'
import { describe, expect, it } from 'vitest'
import { watchOutputParsing } from './output-parsing'

describe('watchOutputParsing', () => {
  it('tells the answers to the queries in the output from the input', async () => {
    const terminal = new Terminal({ allowProposedApi: true })
    const parsing = watchOutputParsing(terminal)
    const sent: Array<[string, boolean]> = []
    terminal.onData((data) => sent.push([data, parsing()]))
    // The device's attributes, the cursor's position and the state of a mode.
    await new Promise<void>((resolve) => terminal.write('\x1b[c\x1b[6n\x1b[?2026$p', resolve))
    terminal.input('dir\r', true)
    // Shift pressed, as xterm.js sends it in win32-input-mode: not user input to it.
    terminal.input('\x1b[16;42;0;1;8;1_', false)
    expect(sent).toEqual([
      ['\x1b[?1;2c', true],
      ['\x1b[1;1R', true],
      ['\x1b[?2026;2$y', true],
      ['dir\r', false],
      ['\x1b[16;42;0;1;8;1_', false],
    ])
    terminal.dispose()
  })
})
