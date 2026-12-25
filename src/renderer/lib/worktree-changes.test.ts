import { describe, expect, it } from 'vitest'
import type { WorktreeChange } from '../../shared/worktrees'
import { changedFile, changedFiles, hasLines, treeOrder } from './worktree-changes'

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

describe('treeOrder', () => {
  it("puts a folder's entries before the files beside it, each by name", () => {
    const paths = ['b.ts', 'src/z.ts', 'a.ts', 'src/lib/x.ts', 'docs/readme.md', 'src/a.ts']
    expect(paths.toSorted(treeOrder)).toEqual([
      'docs/readme.md',
      'src/lib/x.ts',
      'src/a.ts',
      'src/z.ts',
      'a.ts',
      'b.ts',
    ])
  })
})

describe('changedFile', () => {
  it('compares the texts, counting the lines added and removed', () => {
    expect(changedFile(change('src/app.ts'))).toMatchObject({
      path: 'src/app.ts',
      name: 'app.ts',
      folder: 'src',
      type: 'change',
      added: 1,
      removed: 1,
      omitted: null,
    })
  })

  it('tells new, deleted and renamed files', () => {
    expect(changedFile(change('a.ts', { status: 'added', before: null })).type).toBe('new')
    expect(changedFile(change('a.ts', { status: 'deleted', after: null })).type).toBe('deleted')
    expect(
      changedFile(change('b.ts', { status: 'renamed', oldPath: 'a.ts', after: 'one\ntwo\n' })),
    ).toMatchObject({ type: 'rename-pure', oldPath: 'a.ts', added: 0, removed: 0 })
    expect(changedFile(change('b.ts', { status: 'renamed', oldPath: 'a.ts' })).type).toBe(
      'rename-changed',
    )
  })

  it('takes lines that differ only by a carriage return at their end as the same', () => {
    const file = changedFile(change('a.txt', { before: 'a\nb\n', after: 'a\r\nb\r\nc\r\n' }))
    expect([file.added, file.removed]).toEqual([1, 0])
  })

  it('has no lines for a file whose text is left out', () => {
    const file = changedFile(
      change('image.png', { status: 'added', before: null, after: null, omitted: 'binary' }),
    )
    expect(file).toMatchObject({ type: 'new', added: 0, removed: 0, omitted: 'binary' })
    expect(hasLines(file)).toBe(false)
    expect(hasLines(changedFile(change('a.ts')))).toBe(true)
  })
})

describe('changedFiles', () => {
  it('orders the files as a tree', () => {
    const files = changedFiles(null, [change('z.ts'), change('src/a.ts')])
    expect(files.map((file) => file.path)).toEqual(['src/a.ts', 'z.ts'])
  })

  it('keeps the files read the same, and the list itself when none changed', () => {
    const first = changedFiles(null, [change('a.ts'), change('b.ts')])
    expect(changedFiles(first, [change('b.ts'), change('a.ts')])).toBe(first)
    const second = changedFiles(first, [change('a.ts'), change('b.ts', { after: 'three\n' })])
    expect(second).not.toBe(first)
    expect(second[0]).toBe(first[0])
    expect(second[1]).not.toBe(first[1])
    expect(first.map((file) => file.version)).toEqual([1, 1])
    expect(second.map((file) => file.version)).toEqual([1, 2])
    expect(changedFiles(second, [change('a.ts')]).map((file) => file.path)).toEqual(['a.ts'])
  })
})
