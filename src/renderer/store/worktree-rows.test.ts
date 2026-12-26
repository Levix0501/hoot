import { describe, expect, it } from 'vitest'
import type { WorktreeInfo } from '../../shared/worktrees'
import { asMade, listedSessions, projectRows, worktreeRows } from './worktree-rows'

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

const ids = (sessions: readonly { id: string }[]) => sessions.map(({ id }) => id)

describe('asMade', () => {
  it('puts sessions in the order they were made', () => {
    const sessions = [open('b', 20), open('a', 10), open('c', 30)]
    expect(ids(asMade(sessions, []))).toEqual(['a', 'b', 'c'])
    expect(ids(sessions)).toEqual(['b', 'a', 'c'])
  })

  it('goes by when Hoot first kept a saved session, not by when it was opened again', () => {
    const saved = [
      { id: 'saved-a', createdAt: 10 },
      { id: 'saved-b', createdAt: 20 },
    ]
    const sessions = [open('b', 20, 'saved-b'), open('a', 90, 'saved-a'), open('terminal', 15)]
    expect(ids(asMade(sessions, saved))).toEqual(['a', 'terminal', 'b'])
  })
})

/** A session Hoot keeps, in a worktree, or with `null`, in the project's own folder. */
const kept = (id: string, createdAt: number, worktreePath: string | null = null) => ({
  id,
  createdAt,
  worktreePath,
})

/** A kept session while it is open, since `createdAt`. */
const opened = (saved: ReturnType<typeof kept>, createdAt = saved.createdAt) => ({
  ...open(`open-${saved.id}`, createdAt, saved.id),
  worktreePath: saved.worktreePath,
})

describe('projectRows', () => {
  const a = kept('a', 10, '/w/a')
  const b = kept('b', 20)
  const c = kept('c', 30, '/w/c')
  const d = kept('d', 40, '/w/a')
  const saved = [a, b, c, d]
  const listed = [
    worktree('/w/c', 'c-tree', { createdAt: 29 }),
    worktree('/w/a', 'a-tree', { createdAt: 9 }),
  ]
  /** The rows while `sessions` are open. */
  const rowsWith = (...sessions: ReturnType<typeof opened>[]) =>
    projectRows(sessions, saved, listed, {})

  it('has a row for each session as they were made, the oldest first, whichever folder it is in', () => {
    const rows = rowsWith(opened(d), opened(b))
    expect(rows.map((row) => [row.key, row.worktree?.path, row.open?.id, row.closed?.id])).toEqual([
      ['a', '/w/a', undefined, 'a'],
      ['b', undefined, 'open-b', undefined],
      ['c', '/w/c', undefined, 'c'],
      ['d', '/w/a', 'open-d', undefined],
    ])
  })

  it('leaves each row where it is as sessions close and open again', () => {
    for (const rows of [
      rowsWith(opened(a), opened(b), opened(c), opened(d)),
      rowsWith(opened(b), opened(d)),
      rowsWith(),
      rowsWith(opened(d, 90), opened(c, 91), opened(b, 92), opened(a, 93)),
    ]) {
      expect(rows.map(({ key }) => key)).toEqual(['a', 'b', 'c', 'd'])
    }
  })

  it('leaves those made at the same moment in one order', () => {
    const [y, x, z] = [kept('y', 10), kept('x', 10), kept('z', 10)]
    for (const sessions of [[], [opened(z), opened(y)], [opened(x)]]) {
      const rows = projectRows(sessions, [y, x, z], [], {})
      expect(rows.map(({ key }) => key)).toEqual(['x', 'y', 'z'])
    }
  })

  it('puts a session Hoot does not keep, such as a Terminal session, by when it was started', () => {
    const rows = rowsWith({ ...open('terminal', 25), worktreePath: '/w/c' })
    expect(rows.map((row) => [row.key, row.first])).toEqual([
      ['a', true],
      ['b', false],
      ['terminal', true],
      ['c', false],
      ['d', false],
    ])
  })

  it('has the session of a worktree made first stand for it, open or closed', () => {
    for (const rows of [
      rowsWith(opened(a), opened(b), opened(c), opened(d)),
      rowsWith(opened(d)),
      rowsWith(),
    ]) {
      expect(rows.filter(({ first }) => first).map(({ key }) => key)).toEqual(['a', 'c'])
    }
  })

  it('has a row for a worktree without sessions, by when it was made', () => {
    const empty = worktree('/w/empty', 'empty', { createdAt: 25 })
    const rows = projectRows([], saved, [...listed, empty], {})
    expect(rows.map(({ key }) => key)).toEqual(['a', 'b', '/w/empty', 'c', 'd'])
    expect(rows[2]).toMatchObject({ worktree: empty, first: true, open: null, closed: null })
  })

  it('has none for the closed sessions of a worktree that is gone, unless one is open in it', () => {
    const there = listed.filter(({ path }) => path !== '/w/a')
    const without = projectRows([], saved, there, {})
    expect(without.map((row) => [row.key, row.worktree?.missing])).toEqual([
      ['b', undefined],
      ['c', false],
    ])
    const withOne = projectRows([opened(d)], saved, there, {})
    expect(withOne.map((row) => [row.key, row.worktree?.missing])).toEqual([
      ['a', true],
      ['b', undefined],
      ['c', false],
      ['d', true],
    ])
  })

  it('has one for every session, without its worktree, while the worktrees have not been read', () => {
    const rows = projectRows([], saved, undefined, {})
    expect(rows.map((row) => [row.key, row.worktree, row.first])).toEqual([
      ['a', null, false],
      ['b', null, false],
      ['c', null, false],
      ['d', null, false],
    ])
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
