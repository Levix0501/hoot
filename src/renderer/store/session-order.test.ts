import { describe, expect, it } from 'vitest'
import { CHATS_FOLDER } from '../../shared/files'
import { CHAT_TABS, lastShownFirst, relativeSession, tabKey, tabStrip } from './session-order'

describe('relativeSession', () => {
  const order = ['s1', 's2', 's3']

  it('moves forward and back, wrapping around at the ends', () => {
    expect(relativeSession(order, 's1', 1)).toBe('s2')
    expect(relativeSession(order, 's3', 1)).toBe('s1')
    expect(relativeSession(order, 's1', -1)).toBe('s3')
    expect(relativeSession(order, 's2', -1)).toBe('s1')
    expect(relativeSession(['s1'], 's1', 1)).toBe('s1')
  })

  it('does nothing without sessions', () => {
    expect(relativeSession([], null, 1)).toBeNull()
    expect(relativeSession([], null, -1)).toBeNull()
  })
})

describe('tabStrip', () => {
  it("is a row of its own for a project's folder and for each of its worktrees", () => {
    expect(tabStrip({ projectRoot: '/G', worktreePath: null })).toBe('/G')
    const session = { id: 's1', projectRoot: '/G', worktreePath: '/W/G/a-tree' }
    expect(tabStrip(session)).toBe('/W/G/a-tree')
    expect(tabStrip({ ...session, worktreePath: '/W/G/b-tree' })).toBe('/W/G/b-tree')
    expect(tabStrip(CHATS_FOLDER)).toBe(CHAT_TABS)
  })
})

describe('lastShownFirst', () => {
  const rows = ['/G', '/W/G/a-tree', '/W/G/b-tree']

  it('leaves the rows of a project as they are while none was shown', () => {
    expect(lastShownFirst(rows, [])).toEqual(rows)
    expect(lastShownFirst(rows, ['/H', '/W/G/gone'])).toEqual(rows)
  })

  it('puts those that were shown before the others, the one shown last first', () => {
    expect(lastShownFirst(rows, ['/W/G/b-tree'])).toEqual(['/W/G/b-tree', '/G', '/W/G/a-tree'])
    expect(lastShownFirst(rows, ['/H', '/W/G/b-tree', '/W/G/gone', '/G'])).toEqual([
      '/W/G/b-tree',
      '/G',
      '/W/G/a-tree',
    ])
  })
})

describe('tabKey', () => {
  it("is a saved session's id for its session, and a session's own id otherwise", () => {
    expect(tabKey({ id: 's1', savedSessionId: 'v1' })).toBe('v1')
    expect(tabKey({ id: 's3', savedSessionId: null })).toBe('s3')
  })
})
