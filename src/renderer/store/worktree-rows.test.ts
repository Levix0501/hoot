import { describe, expect, it } from 'vitest'
import type { WorktreeInfo } from '../../shared/worktrees'
import {
  asMade,
  listedSessions,
  projectBranches,
  sidebarOrder,
  worktreeRows,
} from './worktree-rows'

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

/** The branches, by what they are checked out in, each with the keys of its sessions. */
const outline = (branches: ReturnType<typeof projectBranches>) =>
  branches.map(({ worktree: checkout, sessions }) => [
    checkout?.path ?? null,
    sessions.map(({ key }) => key),
  ])

describe('projectBranches', () => {
  const a = kept('a', 10, '/w/a')
  const b = kept('b', 20)
  const c = kept('c', 30, '/w/c')
  const d = kept('d', 40, '/w/a')
  const saved = [a, b, c, d]
  const listed = [
    worktree('/w/c', 'c-tree', { createdAt: 29 }),
    worktree('/w/a', 'a-tree', { createdAt: 9 }),
  ]
  /** The branches while `sessions` are open. */
  const branchesWith = (...sessions: ReturnType<typeof opened>[]) =>
    projectBranches(sessions, saved, listed, {})

  it("has the project's own folder first, then its worktrees and their sessions as they were made", () => {
    const branches = branchesWith(opened(d), opened(b))
    expect(outline(branches)).toEqual([
      [null, ['b']],
      ['/w/a', ['a', 'd']],
      ['/w/c', ['c']],
    ])
    expect(branches[1]).toMatchObject({
      worktree: listed[1],
      sessions: [
        { open: null, closed: a },
        { open: { id: 'open-d' }, closed: null },
      ],
    })
  })

  it('leaves everything where it is as sessions close and open again', () => {
    for (const branches of [
      branchesWith(opened(a), opened(b), opened(c), opened(d)),
      branchesWith(opened(b), opened(d)),
      branchesWith(),
      branchesWith(opened(d, 90), opened(c, 91), opened(b, 92), opened(a, 93)),
    ]) {
      expect(outline(branches)).toEqual([
        [null, ['b']],
        ['/w/a', ['a', 'd']],
        ['/w/c', ['c']],
      ])
    }
  })

  it('leaves sessions made at the same moment in one order', () => {
    const [y, x, z] = [kept('y', 10), kept('x', 10), kept('z', 10)]
    for (const sessions of [[], [opened(z), opened(y)], [opened(x)]]) {
      const branches = projectBranches(sessions, [y, x, z], [], {})
      expect(outline(branches)).toEqual([[null, ['x', 'y', 'z']]])
    }
  })

  it('puts a session Hoot does not keep, such as a Terminal session, by when it was started', () => {
    const branches = branchesWith({ ...open('terminal', 25), worktreePath: '/w/c' })
    expect(outline(branches)[2]).toEqual(['/w/c', ['terminal', 'c']])
  })

  it('has every branch, also those without sessions', () => {
    expect(outline(projectBranches([], [], undefined, {}))).toEqual([[null, []]])
    const empty = worktree('/w/empty', 'empty', { createdAt: 25 })
    expect(outline(projectBranches([], saved, [empty, ...listed], {}))).toEqual([
      [null, ['b']],
      ['/w/a', ['a', 'd']],
      ['/w/empty', []],
      ['/w/c', ['c']],
    ])
  })

  it('leaves a worktree whose folder is missing where it was, though not known when it was made', () => {
    const missing = worktree('/w/c', 'c-tree', { createdAt: 0, missing: true })
    const later = worktree('/w/later', 'later', { createdAt: 50 })
    const branches = projectBranches([], saved, [later, listed[1]!, missing], {})
    expect(outline(branches).map(([path]) => path)).toEqual([null, '/w/a', '/w/c', '/w/later'])
  })

  it('has none for a worktree that is gone, nor its closed sessions, unless one is open in it', () => {
    const there = listed.filter(({ path }) => path !== '/w/a')
    expect(outline(projectBranches([], saved, there, {}))).toEqual([
      [null, ['b']],
      ['/w/c', ['c']],
    ])
    const branches = projectBranches([opened(d)], saved, there, {})
    expect(outline(branches)).toEqual([
      [null, ['b']],
      ['/w/a', ['a', 'd']],
      ['/w/c', ['c']],
    ])
    expect(branches[1]?.worktree?.missing).toBe(true)
  })

  it('waits for the worktrees to be read with the closed sessions in them', () => {
    expect(outline(projectBranches([], saved, undefined, {}))).toEqual([[null, ['b']]])
    expect(outline(projectBranches([opened(c)], saved, undefined, {}))).toEqual([
      [null, ['b']],
      ['/w/c', ['c']],
    ])
  })
})

/** An open session of a project, in a worktree, or without one, in the project's own folder. */
const at = (id: string, createdAt: number, projectRoot: string, worktreePath?: string) => ({
  ...open(id, createdAt),
  projectRoot,
  worktreePath: worktreePath ?? null,
})

/** The ids of sessions Hoot does not keep in the sidebar's order. */
const order = (
  roots: readonly string[],
  sessions: ReturnType<typeof at>[],
  worktrees: Record<string, WorktreeInfo[]> = {},
) =>
  ids(
    sidebarOrder(
      roots.map((root) => ({ root })),
      { sessions, savedSessions: [] },
      worktrees,
      {},
    ),
  )

describe('sidebarOrder', () => {
  it('goes by project in the order of the list, then by when each was made', () => {
    const sessions = [at('h1', 1, '/H'), at('g2', 4, '/G'), at('h2', 3, '/H'), at('g1', 2, '/G')]
    expect(order(['/G', '/H'], sessions)).toEqual(['g1', 'g2', 'h1', 'h2'])
    expect(order(['/H', '/G'], sessions)).toEqual(['h1', 'h2', 'g1', 'g2'])
  })

  it("goes by branch in a project, its own folder's first", () => {
    const sessions = [
      at('s1', 1, '/G', '/W/G/b-tree'),
      at('s2', 2, '/G'),
      at('s3', 3, '/O'),
      at('s4', 4, '/G', '/W/G/a-tree'),
      at('s5', 5, '/G', '/W/G/b-tree'),
    ]
    const worktrees = {
      '/G': [
        worktree('/W/G/a-tree', 'a-tree', { createdAt: 3 }),
        worktree('/W/G/b-tree', 'b-tree', { createdAt: 1 }),
      ],
    }
    expect(order(['/G', '/O'], sessions, worktrees)).toEqual(['s2', 's1', 's5', 's4', 's3'])
  })

  it('goes by when Hoot first kept a saved session, not by when it was opened again', () => {
    const projectRoot = '/G'
    const [first, second] = [kept('a', 10), kept('b', 20)]
    const sessions = [
      { ...opened(second), projectRoot },
      { ...opened(first, 90), projectRoot },
    ]
    const savedSessions = [first, second].map((saved) => ({ ...saved, projectRoot }))
    expect(ids(sidebarOrder([{ root: '/G' }], { sessions, savedSessions }, {}, {}))).toEqual([
      'open-a',
      'open-b',
    ])
  })

  it("puts those of other computers' projects, which the list does not have, last", () => {
    expect(order(['/G'], [at('r1', 1, '/R'), at('g1', 2, '/G')])).toEqual(['g1', 'r1'])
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
