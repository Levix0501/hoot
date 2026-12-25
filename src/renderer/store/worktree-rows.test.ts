import { describe, expect, it } from 'vitest'
import type { WorktreeInfo } from '../../shared/worktrees'
import { firstMade, listedSessions, worktreeRows } from './worktree-rows'

const worktree = (path: string, displayName: string, changes: Partial<WorktreeInfo> = {}) => ({
  path,
  branch: displayName,
  displayName,
  name: null,
  issueId: null,
  createdAt: 0,
  missing: false,
  deleting: false,
  locked: false,
  lockReason: null,
  innerMembers: [],
  ...changes,
})

describe('worktreeRows', () => {
  it('lists the worktrees Git lists, by display name', () => {
    const rows = worktreeRows([worktree('/w/b', 'b-tree'), worktree('/w/a', 'a-tree')], [], {})
    expect(rows.map((row) => [row.displayName, row.missing])).toEqual([
      ['a-tree', false],
      ['b-tree', false],
    ])
  })

  it('keeps a row, as missing, for a worktree that is gone while sessions run in it', () => {
    const known = {
      '/w/gone': worktree('/w/gone', 'gone', { deleting: true, locked: true, lockReason: 'x' }),
    }
    const rows = worktreeRows(
      [worktree('/w/a', 'a-tree')],
      ['/w/a', '/w/gone', '/w/unknown'],
      known,
    )
    expect(rows.map((row) => [row.path, row.displayName, row.missing])).toEqual([
      ['/w/a', 'a-tree', false],
      ['/w/gone', 'gone', true],
      ['/w/unknown', 'unknown', true],
    ])
    expect(rows[1]).toMatchObject({ deleting: false, locked: false, lockReason: null })
  })

  it('has no rows for a project without worktrees', () => {
    expect(worktreeRows(undefined, [], {})).toEqual([])
  })
})

const open = (id: string, createdAt: number, savedSessionId: string | null = null) => ({
  id,
  createdAt,
  savedSessionId,
})

describe('firstMade', () => {
  it('gives the session made first, whatever the order of the tabs', () => {
    expect(firstMade([open('b', 20), open('a', 10), open('c', 30)], [])?.id).toBe('a')
    expect(firstMade([], [])).toBeUndefined()
  })

  it('goes by when Hoot first kept a saved session, not by when it was opened again', () => {
    const saved = [
      { id: 'saved-a', createdAt: 10 },
      { id: 'saved-b', createdAt: 20 },
    ]
    const sessions = [open('b', 20, 'saved-b'), open('a', 90, 'saved-a'), open('terminal', 15)]
    expect(firstMade(sessions, saved)?.id).toBe('a')
    expect(firstMade(sessions.slice(0, 1).concat(sessions.slice(2)), saved)?.id).toBe('terminal')
  })
})

const session = (id: string, worktreePath: string | null, title = '') => ({
  id,
  worktreePath,
  title,
})

describe('listedSessions', () => {
  it('gives the sessions as they are while no worktree is being deleted', () => {
    const now = {
      sessions: [session('a', '/w/a'), session('own', null)],
      savedSessions: [session('saved', '/w/a')],
      deletingWorktrees: {},
    }
    expect(listedSessions(now).sessions).toBe(now.sessions)
    expect(listedSessions(now).savedSessions).toBe(now.savedSessions)
  })

  it('gives those of a worktree being deleted as they were when that began, whatever is left of them', () => {
    const before = {
      sessions: [session('a1', '/w/a', 'before'), session('a2', '/w/a')],
      savedSessions: [session('saved', '/w/a')],
    }
    const others = {
      sessions: [session('own', null), session('b', '/w/b')],
      savedSessions: [session('saved-b', '/w/b')],
    }
    const deletingWorktrees = { '/w/a': before }
    const listed = {
      sessions: [...others.sessions, ...before.sessions],
      savedSessions: [...others.savedSessions, ...before.savedSessions],
    }
    // One has changed since, before the window lets go of them.
    const changed = {
      sessions: [session('a1', '/w/a', 'after'), ...others.sessions, before.sessions[1]!],
      savedSessions: [...before.savedSessions, ...others.savedSessions],
    }
    expect(listedSessions({ ...changed, deletingWorktrees })).toEqual(listed)
    expect(listedSessions({ ...others, deletingWorktrees })).toEqual(listed)
  })
})
