import { beforeEach, describe, expect, it } from 'vitest'
import type { WorktreeChange } from '../../shared/worktrees'
import {
  changesView,
  NEW_VIEW,
  noteAgentAtWork,
  readyWork,
  resetChangesView,
  setChangesView,
  takeChanges,
  UNREAD,
  useChanges,
  type ReadChanges,
} from './changes-store'

const PATH = '/work/shop-worktrees/issue-1'

function change(path: string, changes: Partial<WorktreeChange> = {}): WorktreeChange {
  return {
    path,
    oldPath: null,
    status: 'modified',
    before: 'one\ntwo\n',
    after: 'one\n2\n',
    omitted: null,
    ...changes,
  }
}

const kept = (): ReadChanges => useChanges.getState().byWorktree[PATH] ?? UNREAD

/** Reads that the worktree changed `files`, not merged, its agent at rest unless told otherwise. */
const read = (files: WorktreeChange[], atRest = true) =>
  takeChanges(PATH, { ok: true, files, merged: false }, atRest)

/** Reads that the work of the worktree is merged, `files` differing still, its agent at rest unless told otherwise. */
const readMerged = (files: WorktreeChange[] = [], atRest = true) =>
  takeChanges(PATH, { ok: true, files, merged: true }, atRest)

/** Reads the worktree in vain, as while it is being deleted. */
const failToRead = () =>
  takeChanges(PATH, { ok: false, message: 'The worktree no longer exists.' }, true)

/** The paths of the files to merge and review, or that they are merged; `null` for neither. */
const offered = () => {
  const ready = readyWork(kept())
  return ready === null || ready === 'merged' ? ready : ready.map((file) => file.path)
}

beforeEach(() => {
  useChanges.setState({ byWorktree: {}, views: {} })
})

describe('what a worktree has for the user to take over', () => {
  it('is nothing until it is read, nor when it changed nothing', () => {
    expect(offered()).toBeNull()
    read([])
    expect(kept().files).toEqual([])
    expect(offered()).toBeNull()
  })

  it('is the files it changed, also without lines to show, as a binary file', () => {
    read([change('image.png', { status: 'added', before: null, after: null, omitted: 'binary' })])
    expect(offered()).toEqual(['image.png'])
    read([])
    expect(offered()).toBeNull()
  })

  it('is that they are merged once they are, also while they differ still, as after a squash merge', () => {
    read([change('app.ts')])
    readMerged()
    expect(offered()).toBe('merged')
    readMerged([change('app.ts')])
    expect(offered()).toBe('merged')
    // More is changed in it.
    read([change('lib.ts')])
    expect(offered()).toEqual(['lib.ts'])
  })

  it('is nothing once its agent works, until it is read with it at rest again', () => {
    read([change('app.ts')])
    noteAgentAtWork(PATH)
    expect(offered()).toBeNull()
    // Still there to show in its changes, which can be open meanwhile and read them again.
    expect(kept().files).toHaveLength(1)
    read([change('app.ts'), change('lib.ts')], false)
    expect(offered()).toBeNull()
    read([change('app.ts'), change('lib.ts')])
    expect(offered()).toEqual(['app.ts', 'lib.ts'])
    readMerged()
    noteAgentAtWork(PATH)
    expect(offered()).toBeNull()
  })

  it('stays when it is read again without telling whether its agent is at rest', () => {
    read([change('app.ts')])
    read([change('app.ts'), change('lib.ts')], false)
    expect(offered()).toEqual(['app.ts', 'lib.ts'])
  })

  it('stays as it was read when it cannot be read again', () => {
    read([change('app.ts')])
    failToRead()
    expect(kept().failure).toBe('The worktree no longer exists.')
    expect(offered()).toEqual(['app.ts'])
    read([change('app.ts')])
    expect(kept().failure).toBeNull()
    readMerged()
    failToRead()
    expect(offered()).toBe('merged')
  })
})

describe('takeChanges', () => {
  it('leaves everything as it is when nothing changed since', () => {
    read([change('app.ts')])
    const before = useChanges.getState()
    read([change('app.ts')])
    expect(useChanges.getState()).toBe(before)
  })

  it("keeps each worktree's own", () => {
    read([change('app.ts')])
    takeChanges('/work/shop-worktrees/issue-2', { ok: true, files: [], merged: false }, true)
    noteAgentAtWork('/work/shop-worktrees/issue-2')
    expect(offered()).toEqual(['app.ts'])
  })
})

describe('how the changes of a worktree show', () => {
  it("is kept for each worktree's tab, until a new one opens", () => {
    expect(changesView(PATH)).toEqual(NEW_VIEW)
    setChangesView(PATH, { wrap: true })
    setChangesView(PATH, { mode: 'split' })
    expect(changesView(PATH)).toEqual({ ...NEW_VIEW, wrap: true, mode: 'split' })
    expect(changesView('/work/shop-worktrees/issue-2')).toEqual(NEW_VIEW)
    resetChangesView(PATH)
    expect(changesView(PATH)).toEqual(NEW_VIEW)
  })
})
