import { describe, expect, it } from 'vitest'
import { CHATS_FOLDER } from '../../shared/files'
import {
  CHAT_TABS,
  inTabOrder,
  projectRow,
  relativeSession,
  sidebarOrder,
  tabKey,
  tabStrip,
} from './session-order'

const project = (root: string) => ({ id: root.charCodeAt(1), root, name: root.slice(1) })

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
  it("is the root of a session's worktree, and its project's for the project's own folder", () => {
    expect(tabStrip({ projectRoot: '/G', worktreePath: '/W/G/a-tree' })).toBe('/W/G/a-tree')
    expect(tabStrip({ projectRoot: '/G', worktreePath: null })).toBe('/G')
  })
})

/** A session in a project's own folder, or in one of its worktrees. */
function own(projectRoot: string, worktreePath: string | null = null) {
  return { projectRoot, worktreePath }
}

describe('projectRow', () => {
  // Sessions in G's own folder, in two of its worktrees and in H.
  const sessions = [own('/G'), own('/G', '/W/G/a-tree'), own('/H'), own('/G', '/W/G/b-tree')]

  it("is the project's row the main area showed last", () => {
    expect(projectRow('/G', sessions, {}, [], ['/H', '/W/G/b-tree', '/G'])).toBe('/W/G/b-tree')
    expect(projectRow('/G', sessions, {}, [], ['/G', '/W/G/b-tree'])).toBe('/G')
    expect(projectRow('/H', sessions, {}, [], ['/W/G/a-tree', '/H'])).toBe('/H')
  })

  it("is the project's first row with tabs open when the main area showed none of them", () => {
    expect(projectRow('/G', sessions, {}, [], [])).toBe('/G')
    expect(projectRow('/G', sessions.slice(1), {}, [], ['/H'])).toBe('/W/G/a-tree')
  })

  it('passes over the rows shown before that no longer have tabs open', () => {
    expect(projectRow('/G', sessions, {}, [], ['/W/G/gone', '/W/G/a-tree'])).toBe('/W/G/a-tree')
  })

  it('counts the files open in the rows of the project, after the sessions', () => {
    const files = {
      '/W/G/d-tree': { folder: { projectRoot: '/G', worktreePath: '/W/G/d-tree' }, tabs: ['f'] },
      '/W/G/e-tree': { folder: { projectRoot: '/G', worktreePath: '/W/G/e-tree' }, tabs: [] },
      '/H': { folder: { projectRoot: '/H', worktreePath: null }, tabs: ['f'] },
    }
    const session = own('/G', '/W/G/c-tree')
    expect(projectRow('/G', [session], files, [], [])).toBe('/W/G/c-tree')
    expect(projectRow('/G', [session], files, [], ['/W/G/d-tree'])).toBe('/W/G/d-tree')
    expect(projectRow('/G', [], files, [], ['/W/G/e-tree', '/H'])).toBe('/W/G/d-tree')
  })

  it('counts the web pages open in the rows of the project, after the sessions and files', () => {
    const files = {
      '/W/G/d-tree': { folder: { projectRoot: '/G', worktreePath: '/W/G/d-tree' }, tabs: ['f'] },
    }
    const browsers = [
      { strip: '/H', folder: { projectRoot: '/H', worktreePath: null } },
      { strip: '/W/G/a-tree', folder: { projectRoot: '/G', worktreePath: '/W/G/a-tree' } },
    ]
    expect(projectRow('/G', [], {}, browsers, [])).toBe('/W/G/a-tree')
    expect(projectRow('/G', [], files, browsers, [])).toBe('/W/G/d-tree')
    expect(projectRow('/G', [], files, browsers, ['/H', '/W/G/a-tree'])).toBe('/W/G/a-tree')
    expect(projectRow('/O', [], files, browsers, [])).toBeNull()
  })

  it("counts the project's own pages in its own row, after all else", () => {
    const session = own('/G', '/W/G/c-tree')
    expect(projectRow('/G', [], {}, [], [], true)).toBe('/G')
    expect(projectRow('/G', [session], {}, [], [], true)).toBe('/W/G/c-tree')
    expect(projectRow('/G', [session], {}, [], ['/H', '/G'], true)).toBe('/G')
  })

  it('is none while no tab is open in the project', () => {
    expect(projectRow('/O', sessions, {}, [], ['/O'])).toBeNull()
    // Nor in the row of no folder, which no project's page shows.
    const files = { [CHAT_TABS]: { folder: CHATS_FOLDER, tabs: ['f'] } }
    expect(projectRow('/O', [], files, [], [CHAT_TABS])).toBeNull()
  })
})

describe('tabKey', () => {
  it("is a saved session's id for its session, and a session's own id otherwise", () => {
    expect(tabKey({ id: 's1', savedSessionId: 'v1' })).toBe('v1')
    expect(tabKey({ id: 's3', savedSessionId: null })).toBe('s3')
  })
})

describe('inTabOrder', () => {
  const tabs = [
    { key: 'a', createdAt: 1 },
    { key: 'c', createdAt: 3 },
    { key: 'b', createdAt: 2 },
    { key: 'd', createdAt: 4 },
  ]
  const keys = (order: readonly string[]) =>
    inTabOrder(tabs, (tab) => tab.key, order).map((tab) => tab.key)

  it('puts the tabs in the order they were made when none was dragged', () => {
    expect(keys([])).toEqual(['a', 'b', 'c', 'd'])
  })

  it('puts the tabs in the order given, and the others after them in the order they were made', () => {
    expect(keys(['c', 'a'])).toEqual(['c', 'a', 'b', 'd'])
    expect(keys(['gone', 'd', 'b', 'c', 'a'])).toEqual(['d', 'b', 'c', 'a'])
  })
})
