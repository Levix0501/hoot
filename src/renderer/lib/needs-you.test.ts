import { describe, expect, it } from 'vitest'
import { sessionsCalling, slidingRows, type CallingSession, type SlidingRow } from './needs-you'

const session = (id: string, changes: Partial<CallingSession> = {}): CallingSession => ({
  id,
  toolId: 'claude',
  status: 'running',
  exit: null,
  title: '',
  workingSince: null,
  attention: null,
  turns: [],
  failure: null,
  programStatus: 'idle',
  unread: false,
  stateSince: 0,
  createdAt: 0,
  ...changes,
})

const ids = (sessions: readonly CallingSession[]) => sessions.map(({ id }) => id)

const NONE_OPEN: ReadonlySet<string> = new Set()

describe('sessionsCalling', () => {
  it('lists those waiting for an answer, then those that failed, then those done', () => {
    const ended = { code: null, signal: null, abnormal: true }
    expect(
      ids(
        sessionsCalling(
          [
            session('done', { unread: true, stateSince: 1 }),
            session('error', { programStatus: 'error', stateSince: 3 }),
            session('cut-off', { status: 'exited', exit: ended, stateSince: 2 }),
            session('waiting', { programStatus: 'blocked', stateSince: 4 }),
          ],
          NONE_OPEN,
        ),
      ),
    ).toEqual(['waiting', 'cut-off', 'error', 'done'])
  })

  it('leaves out those that call for nothing', () => {
    const ended = { code: 0, signal: null, abnormal: false }
    expect(
      sessionsCalling(
        [
          session('starting', { status: 'starting', programStatus: null }),
          session('working', { programStatus: 'working' }),
          session('viewed', { programStatus: 'done' }),
          session('running', { toolId: 'shell', programStatus: null }),
          session('ended', { status: 'exited', exit: ended }),
          session('offline', { programStatus: 'blocked', offline: true }),
        ],
        NONE_OPEN,
      ),
    ).toEqual([])
  })

  it('puts the one that has called for longest first, by when it was made where that is not known', () => {
    expect(
      ids(
        sessionsCalling(
          [
            session('last', { programStatus: 'blocked', stateSince: 30 }),
            session('second', { programStatus: 'blocked', stateSince: null, createdAt: 20 }),
            session('first', { programStatus: 'blocked', stateSince: 10, createdAt: 40 }),
          ],
          NONE_OPEN,
        ),
      ),
    ).toEqual(['first', 'second', 'last'])
  })

  it('leaves out those the user has open', () => {
    const sessions = [
      session('on-the-left', { programStatus: 'blocked' }),
      session('other', { programStatus: 'blocked' }),
      session('of-the-task', { programStatus: 'error' }),
    ]
    expect(ids(sessionsCalling(sessions, new Set(['on-the-left', 'of-the-task'])))).toEqual([
      'other',
    ])
  })
})

const rows = (...entries: Array<[string, SlidingRow<unknown>['motion']]>) =>
  entries.map(([id, motion]) => ({ item: { id }, motion }))
const items = (...names: string[]) => names.map((id) => ({ id }))

describe('slidingRows', () => {
  it('has what comes to a list slide in, and leaves what was there still', () => {
    const once = slidingRows(rows(['a', null], ['b', null]), items('a', 'new', 'b'))
    expect(once).toEqual(rows(['a', null], ['new', 'coming'], ['b', null]))
    expect(slidingRows(once, items('a', 'new', 'b'))).toEqual(once)
  })

  it('keeps what left where it was, in its order', () => {
    const before = rows(['a', null], ['b', null], ['c', null], ['d', null])
    expect(slidingRows(before, items('d'))).toEqual(
      rows(['a', 'leaving'], ['b', 'leaving'], ['c', 'leaving'], ['d', null]),
    )
    expect(slidingRows(before, items('a', 'new'))).toEqual(
      rows(['a', null], ['b', 'leaving'], ['c', 'leaving'], ['d', 'leaving'], ['new', 'coming']),
    )
    expect(slidingRows(before, [])).toEqual(
      rows(['a', 'leaving'], ['b', 'leaving'], ['c', 'leaving'], ['d', 'leaving']),
    )
  })

  it('has what comes back as it leaves slide in again', () => {
    const leaving = slidingRows(rows(['a', null], ['b', null]), items('b'))
    expect(slidingRows(leaving, items('a', 'b'))).toEqual(rows(['a', 'coming'], ['b', null]))
  })
})
