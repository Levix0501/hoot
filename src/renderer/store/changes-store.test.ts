import { beforeEach, describe, expect, it } from 'vitest'
import type { WorktreeChange } from '../../shared/worktrees'
import {
  changesView,
  filesToReview,
  NEW_VIEW,
  noteAgentAtWork,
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

/** Reads that the worktree changed `files`, its agent at rest unless told otherwise. */
const read = (files: WorktreeChange[], atRest = true) =>
  takeChanges(PATH, { ok: true, files }, atRest)

/** The paths of the files to merge and review; `null` for none. */
const offered = () => filesToReview(kept())?.map((file) => file.path) ?? null

beforeEach(() => {
  useChanges.setState({ byWorktree: {}, views: {} })
})

describe('the files to merge and review in a worktree', () => {
  it('are none until they are read, nor when it changed nothing', () => {
    expect(offered()).toBeNull()
    read([])
    expect(kept().files).toEqual([])
    expect(offered()).toBeNull()
  })

  it('are those it changed, also without lines to show, as a binary file', () => {
    read([change('image.png', { status: 'added', before: null, after: null, omitted: 'binary' })])
    expect(offered()).toEqual(['image.png'])
    read([])
    expect(offered()).toBeNull()
  })

  it('are none once its agent works, until they are read with it at rest again', () => {
    read([change('app.ts')])
    noteAgentAtWork(PATH)
    expect(offered()).toBeNull()
    // Still there to show in its changes, which can be open meanwhile and read them again.
    expect(kept().files).toHaveLength(1)
    read([change('app.ts'), change('lib.ts')], false)
    expect(offered()).toBeNull()
    read([change('app.ts'), change('lib.ts')])
    expect(offered()).toEqual(['app.ts', 'lib.ts'])
  })

  it('stay offered when they are read by their tab, which does not tell whether it is at rest', () => {
    read([change('app.ts')])
    read([change('app.ts'), change('lib.ts')], false)
    expect(offered()).toEqual(['app.ts', 'lib.ts'])
  })

  it('stay as they were read when they cannot be read again, as while it is being deleted', () => {
    read([change('app.ts')])
    takeChanges(PATH, { ok: false, message: 'The worktree no longer exists.' }, true)
    expect(kept().failure).toBe('The worktree no longer exists.')
    expect(offered()).toEqual(['app.ts'])
    read([change('app.ts')])
    expect(kept().failure).toBeNull()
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
    takeChanges('/work/shop-worktrees/issue-2', { ok: true, files: [] }, true)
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
