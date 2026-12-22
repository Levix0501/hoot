import { Terminal } from '@xterm/xterm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loopbackAddressesIn, watchShownAddresses } from './shown-addresses'

describe('loopbackAddressesIn', () => {
  it.each([
    ['  ➜  Local:   http://localhost:5173/', ['http://localhost:5173/']],
    ['Serving on http://127.0.0.1:8000.', ['http://127.0.0.1:8000/']],
    ['http://localhost:3000/a?b=1#c, then', ['http://localhost:3000/a?b=1#c']],
    ['It runs at **http://localhost:6006** now', ['http://localhost:6006/']],
    ['[docs](http://localhost:4321/docs/)', ['http://localhost:4321/docs/']],
    ['打开 http://localhost:5173，再看', ['http://localhost:5173/']],
    ['http://app.localhost:3000', ['http://app.localhost:3000/']],
    ['http://[::1]:8080/x', ['http://[::1]:8080/x']],
    // Every address of the computer, which no page opens at.
    ['listening on http://0.0.0.0:8080', ['http://localhost:8080/']],
    ['listening on http://[::]:8080/', ['http://localhost:8080/']],
    [
      'http://localhost:1/ and https://localhost:2/',
      ['http://localhost:1/', 'https://localhost:2/'],
    ],
  ])('reads %j', (line, addresses) => {
    expect(loopbackAddressesIn(line)).toEqual(addresses)
  })

  it.each([
    'https://example.com/',
    'Network: http://192.168.1.20:5173/',
    'http://localhost.example.com/',
    'http://localhosts/',
    'http://localhost:517311/',
    'http://localhost:99999/',
    'localhost:5173',
  ])('takes none from %j', (line) => {
    expect(loopbackAddressesIn(line)).toEqual([])
  })
})

describe('watchShownAddresses', () => {
  let terminal: Terminal

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    terminal = new Terminal({ allowProposedApi: true, cols: 40, rows: 5, scrollback: 100 })
  })
  afterEach(() => {
    terminal.dispose()
    vi.useRealTimers()
  })

  /** Writes to the terminal, which parses it once timers run. */
  const write = async (text: string) => {
    const written = new Promise<void>((resolve) => terminal.write(text, resolve))
    await vi.advanceTimersByTimeAsync(10)
    await written
  }

  it('gives one address for each server, the one shown last first', async () => {
    const addresses = watchShownAddresses(terminal)
    await write('http://localhost:5173/settings/profile\r\nhttp://localhost:6006/\r\n')
    expect(addresses()).toEqual([
      'http://localhost:6006/',
      'http://localhost:5173/settings/profile',
    ])
    await write('http://127.0.0.1:5173/\r\n')
    expect(addresses()).toEqual(['http://127.0.0.1:5173/', 'http://localhost:6006/'])
  })

  it('reads an address across the rows it wraps over, and the lines above the screen', async () => {
    const addresses = watchShownAddresses(terminal)
    await write(`Local: http://localhost:5173/${'a'.repeat(60)}\r\n${'\r\n'.repeat(20)}`)
    expect(addresses()).toEqual([`http://localhost:5173/${'a'.repeat(60)}`])
  })

  it('keeps an address that a program with the whole screen showed for a moment', async () => {
    const addresses = watchShownAddresses(terminal)
    await write('\x1b[?1049hhttp://localhost:5173/')
    await vi.advanceTimersByTimeAsync(3_000)
    await write('\x1b[2J\x1b[H')
    expect(addresses()).toEqual(['http://localhost:5173/'])
  })
})
