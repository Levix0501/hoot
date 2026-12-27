import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  openFirst,
  RELAY_DELAY_MS,
  RELAY_RETRY_MS,
  type Channel,
  type OpenError,
  type Opened,
  type OpenRequest,
  type Transport,
} from '../src/remote/channel'

/** A channel that only knows whether it was closed. */
function channel(): Channel & { close: ReturnType<typeof vi.fn<() => void>> } {
  return {
    fingerprint: 'ab'.repeat(32),
    binding: new Uint8Array(32),
    closed: false,
    send: () => {},
    listen: () => {},
    onClose: () => () => {},
    setMaxLine: () => {},
    close: vi.fn<() => void>(),
  }
}

/** A transport whose connections open as `answers` says, each after its delay, and what it was asked. */
function transport(
  answers: Record<string, { opened: Opened | 'throws'; afterMs?: number }>,
): Transport & { asked: OpenRequest[] } {
  const asked: OpenRequest[] = []
  return {
    asked,
    open: (request) =>
      new Promise((resolve, reject) => {
        asked.push(request)
        const answer = answers[request.host]!
        setTimeout(() => {
          if (answer.opened === 'throws') reject(new Error('The module failed.'))
          else resolve(answer.opened)
        }, answer.afterMs ?? 0)
      }),
  }
}

const failed = (error: OpenError): { opened: Opened } => ({ opened: { ok: false, error } })
const opens = (opened: Channel, afterMs: number) => ({
  opened: { ok: true as const, channel: opened },
  afterMs,
})
const REQUEST = { protocol: 'hoot', fingerprint: 'ab'.repeat(32) }
const port = 4668

describe('openFirst', () => {
  it('takes the address that answers first, and closes those that answer later', async () => {
    const late = channel()
    const early = channel()
    const opened = await openFirst(
      transport({
        '192.168.1.20': { opened: { ok: true, channel: late }, afterMs: 30 },
        '100.101.102.103': { opened: { ok: true, channel: early }, afterMs: 5 },
        'nowhere.invalid': failed('unreachable'),
      }),
      { hosts: ['192.168.1.20', '100.101.102.103', 'nowhere.invalid'], port },
      REQUEST,
    )
    expect(opened).toEqual({ ok: true, channel: early, host: '100.101.102.103' })
    await vi.waitFor(() => expect(late.close).toHaveBeenCalled())
    expect(early.close).not.toHaveBeenCalled()
  })

  it('waits for an address that answers after others failed', async () => {
    const opened = await openFirst(
      transport({
        '192.168.1.20': failed('not-sharing'),
        '100.101.102.103': { opened: { ok: true, channel: channel() }, afterMs: 20 },
      }),
      { hosts: ['192.168.1.20', '100.101.102.103'], port },
      REQUEST,
    )
    expect(opened).toMatchObject({ ok: true, host: '100.101.102.103' })
  })

  it('tells first what the user can do most about when no address answers', async () => {
    const cases: [OpenError[], OpenError][] = [
      [['unreachable', 'local-network', 'not-sharing'], 'local-network'],
      [['unreachable', 'not-hoot', 'not-sharing'], 'not-sharing'],
      [['unreachable', 'not-hoot'], 'not-hoot'],
      [['unreachable', 'wrong-computer'], 'unreachable'],
      [['wrong-computer', 'not-sharing'], 'not-sharing'],
      [['wrong-computer', 'wrong-computer'], 'wrong-computer'],
    ]
    for (const [errors, told] of cases) {
      const hosts = errors.map((_, index) => `10.0.0.${index}`)
      const answers = Object.fromEntries(hosts.map((host, index) => [host, failed(errors[index]!)]))
      expect(await openFirst(transport(answers), { hosts, port }, REQUEST)).toEqual({
        ok: false,
        error: told,
      })
    }
  })

  it('takes a connection that failed to open for an address that did not answer', async () => {
    const failing = transport({ '10.0.0.1': { opened: 'throws' } })
    expect(await openFirst(failing, { hosts: ['10.0.0.1'], port }, REQUEST)).toEqual({
      ok: false,
      error: 'unreachable',
    })
  })

  it('reaches nothing without an address', async () => {
    expect(await openFirst(transport({}), { hosts: [], port }, REQUEST)).toEqual({
      ok: false,
      error: 'unreachable',
    })
  })
})

describe('openFirst with a relay', () => {
  const relay = { host: 'relay.example.com', port: 4678 }
  const place = { hosts: ['192.168.1.20'], port, relay }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('leaves the relay alone when an address of the computer’s own answers soon', async () => {
    vi.useFakeTimers()
    const own = transport({ '192.168.1.20': opens(channel(), RELAY_DELAY_MS - 1) })
    const opened = openFirst(own, place, REQUEST)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await opened).toMatchObject({ ok: true, host: '192.168.1.20' })
    expect(own.asked).toHaveLength(1)
  })

  it('tries the relay when none answers soon, which it asks for the computer', async () => {
    vi.useFakeTimers()
    const relayed = channel()
    const away = transport({
      '192.168.1.20': { ...failed('unreachable'), afterMs: 10_000 },
      'relay.example.com': opens(relayed, 100),
    })
    const opened = openFirst(away, place, REQUEST)
    await vi.advanceTimersByTimeAsync(RELAY_DELAY_MS - 1)
    expect(away.asked).toEqual([{ ...REQUEST, host: '192.168.1.20', port }])
    await vi.advanceTimersByTimeAsync(101)
    expect(await opened).toEqual({ ok: true, channel: relayed, host: null })
    const serverName = `${'ab'.repeat(16)}.relay.example.com`
    expect(away.asked[1]).toEqual({ ...REQUEST, ...relay, serverName })
  })

  it('does not wait for the relay’s turn once none can answer', async () => {
    vi.useFakeTimers()
    const away = transport({
      '192.168.1.20': failed('unreachable'),
      'relay.example.com': opens(channel(), 0),
    })
    const opened = openFirst(away, place, REQUEST)
    await vi.advanceTimersByTimeAsync(1)
    expect(await opened).toMatchObject({ ok: true, host: null })
  })

  it('asks the relay again while an address of the computer’s own may still answer', async () => {
    vi.useFakeTimers()
    const answers: Parameters<typeof transport>[0] = {
      '192.168.1.20': { ...failed('unreachable'), afterMs: 10_000 },
      'relay.example.com': failed('unreachable'),
    }
    const away = transport(answers)
    const opened = openFirst(away, place, REQUEST)
    await vi.advanceTimersByTimeAsync(RELAY_RETRY_MS)
    expect(away.asked).toHaveLength(2)
    // The computer started, and came to its relay.
    answers['relay.example.com'] = opens(channel(), 0)
    await vi.advanceTimersByTimeAsync(RELAY_RETRY_MS)
    expect(await opened).toMatchObject({ ok: true, host: null })
    expect(away.asked).toHaveLength(3)
  })

  it('gives up once neither can answer, though the relay said nothing for as long', async () => {
    vi.useFakeTimers()
    const offline = transport({
      '192.168.1.20': { ...failed('unreachable'), afterMs: 10_000 },
      'relay.example.com': { ...failed('unreachable'), afterMs: 10_000 },
    })
    const opened = openFirst(offline, place, REQUEST)
    await vi.advanceTimersByTimeAsync(RELAY_DELAY_MS + 10_000)
    expect(await opened).toEqual({ ok: false, error: 'unreachable' })
    expect(offline.asked).toHaveLength(2)
  })

  it('takes an address of the computer’s own that answers while the relay is tried', async () => {
    vi.useFakeTimers()
    const relayed = channel()
    const slow = transport({
      '192.168.1.20': opens(channel(), RELAY_DELAY_MS + 100),
      'relay.example.com': opens(relayed, 200),
    })
    const opened = openFirst(slow, place, REQUEST)
    await vi.advanceTimersByTimeAsync(RELAY_DELAY_MS + 200)
    expect(await opened).toMatchObject({ ok: true, host: '192.168.1.20' })
    expect(relayed.close).toHaveBeenCalled()
  })

  it('tells why the computer’s own addresses did not answer, not why the relay did not', async () => {
    for (const own of ['local-network', 'wrong-computer'] as const) {
      const neither = transport({
        '192.168.1.20': failed(own),
        'relay.example.com': failed('not-sharing'),
      })
      expect(await openFirst(neither, place, REQUEST)).toEqual({ ok: false, error: own })
      expect(neither.asked).toHaveLength(2)
    }
  })
})
