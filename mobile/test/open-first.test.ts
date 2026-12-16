import { describe, expect, it, vi } from 'vitest'
import {
  openFirst,
  type Channel,
  type OpenError,
  type Opened,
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

/** A transport whose connections open as `answers` says, each after its delay. */
function transport(
  answers: Record<string, { opened: Opened | 'throws'; afterMs?: number }>,
): Transport {
  return {
    open: ({ host }) =>
      new Promise((resolve, reject) => {
        const answer = answers[host]!
        setTimeout(() => {
          if (answer.opened === 'throws') reject(new Error('The module failed.'))
          else resolve(answer.opened)
        }, answer.afterMs ?? 0)
      }),
  }
}

const failed = (error: OpenError): { opened: Opened } => ({ opened: { ok: false, error } })
const REQUEST = { port: 4668, protocol: 'hoot' }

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
      ['192.168.1.20', '100.101.102.103', 'nowhere.invalid'],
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
      ['192.168.1.20', '100.101.102.103'],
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
      expect(await openFirst(transport(answers), hosts, REQUEST)).toEqual({
        ok: false,
        error: told,
      })
    }
  })

  it('takes a connection that failed to open for an address that did not answer', async () => {
    expect(
      await openFirst(transport({ '10.0.0.1': { opened: 'throws' } }), ['10.0.0.1'], REQUEST),
    ).toEqual({ ok: false, error: 'unreachable' })
  })

  it('reaches nothing without an address', async () => {
    expect(await openFirst(transport({}), [], REQUEST)).toEqual({ ok: false, error: 'unreachable' })
  })
})
