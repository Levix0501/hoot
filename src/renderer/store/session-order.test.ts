import { describe, expect, it } from 'vitest'
import { CHATS_FOLDER } from '../../shared/files'
import {
  CHAT_TABS,
  lastShownFirst,
  relativeSession,
  sidebarOrder,
  tabKey,
  tabStrip,
} from './session-order'

const project = (root: string) => ({
  id: root.charCodeAt(1),
  root,
  name: root.slice(1),
  icon: null,
})

describe('sidebarOrder', () => {
  it('groups sessions by project in list order, then by start order', () => {
    const sessions = [
      { id: 'h1', projectRoot: '/H', worktreePath: null },
      { id: 'g1', projectRoot: '/G', worktreePath: null },
      { id: 'h2', projectRoot: '/H', worktreePath: null },
      { id: 'g2', projectRoot: '/G', worktreePath: null },
    ]
    expect(
      sidebarOrder([project('/G'), project('/H')], sessions).map((session) => session.id),
    ).toEqual(['g1', 'g2', 'h1', 'h2'])
    expect(
      sidebarOrder([project('/H'), project('/G')], sessions).map((session) => session.id),
    ).toEqual(['h1', 'h2', 'g1', 'g2'])
  })
})

describe('sidebarOrder with worktrees', () => {
  it('puts the sessions of the main worktree first, then those of each worktree in row order', () => {
    const sessions = [
      { id: 's1', projectRoot: '/G', worktreePath: null },
      { id: 's2', projectRoot: '/G', worktreePath: null },
      { id: 's3', projectRoot: '/G', worktreePath: '/W/G/b-tree' },
      { id: 's4', projectRoot: '/G', worktreePath: '/W/G/a-tree' },
      { id: 's5', projectRoot: '/O', worktreePath: null },
      { id: 's6', projectRoot: '/G', worktreePath: '/W/G/a-tree' },
    ]
    const rows: Record<string, string[]> = { '/G': ['/W/G/a-tree', '/W/G/b-tree'] }
    expect(
      sidebarOrder([project('/G'), project('/O')], sessions, (root) => rows[root] ?? []).map(
        (session) => session.id,
      ),
    ).toEqual(['s1', 's2', 's4', 's6', 's3', 's5'])
  })

  it('keeps sessions of a worktree without a row with their project', () => {
    const sessions = [
      { id: 'w1', projectRoot: '/G', worktreePath: '/W/G/gone' },
      { id: 'm1', projectRoot: '/G', worktreePath: null },
      { id: 'h1', projectRoot: '/H', worktreePath: null },
    ]
    expect(
      sidebarOrder([project('/G'), project('/H')], sessions).map((session) => session.id),
    ).toEqual(['m1', 'w1', 'h1'])
  })
})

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
