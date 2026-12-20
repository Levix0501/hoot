import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorktreeChange } from '../../shared/worktrees'
import { removeTestFolder } from '../test-support'
import { isBinary, parseRawDiff, readChanges, type ChangedRepository } from './changes'
import { git, makeRepository, makeSandbox } from './test-support'
import type { GitContext } from './repositories'

describe('parseRawDiff', () => {
  it('reads changes, renames among them, from NUL-separated fields', () => {
    const zero = '0'.repeat(40)
    const old = 'a'.repeat(40)
    const output = [
      `:100644 100644 ${old} ${zero} M`,
      'src/app.ts',
      `:100644 100644 ${old} ${zero} R087`,
      'old name.md',
      'docs/new name.md',
      `:000000 100644 ${zero} ${zero} A`,
      'added.txt',
      `:100644 000000 ${old} ${zero} D`,
      'gone.txt',
      '',
    ].join('\0')
    expect(parseRawDiff(output)).toEqual([
      {
        status: 'M',
        path: 'src/app.ts',
        oldPath: null,
        oldMode: '100644',
        newMode: '100644',
        oldObject: old,
      },
      {
        status: 'R',
        path: 'docs/new name.md',
        oldPath: 'old name.md',
        oldMode: '100644',
        newMode: '100644',
        oldObject: old,
      },
      {
        status: 'A',
        path: 'added.txt',
        oldPath: null,
        oldMode: '000000',
        newMode: '100644',
        oldObject: zero,
      },
      {
        status: 'D',
        path: 'gone.txt',
        oldPath: null,
        oldMode: '100644',
        newMode: '000000',
        oldObject: old,
      },
    ])
  })

  it('reads nothing from no output', () => {
    expect(parseRawDiff('')).toEqual([])
  })
})

describe('isBinary', () => {
  it('tells a zero byte among the first 8000', () => {
    expect(isBinary(Buffer.from('text\n'))).toBe(false)
    expect(isBinary(Buffer.from([0x50, 0x4e, 0x47, 0x00, 0x01]))).toBe(true)
    expect(isBinary(Buffer.concat([Buffer.alloc(8000, 0x61), Buffer.from([0])]))).toBe(false)
  })
})

const write = (file: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}
const commit = (directory: string, message: string) => {
  git(directory, 'add', '-A')
  git(directory, 'commit', '-q', '-m', message)
}
const byPath = (changes: WorktreeChange[]) =>
  Object.fromEntries(changes.map((change) => [change.path, change]))

describe('readChanges', () => {
  let root: string
  let context: GitContext
  let project: string
  let worktree: string

  const outer = (): ChangedRepository => ({ repository: project, path: worktree, relativePath: '' })

  beforeEach(() => {
    const sandbox = makeSandbox('hoot-changes-')
    root = sandbox.root
    context = sandbox.context
    project = makeRepository(path.join(root, 'project'))
    write(path.join(project, 'kept.txt'), 'one\ntwo\nthree\n')
    write(path.join(project, 'gone.txt'), 'bye\n')
    write(path.join(project, 'moved.md'), 'a\nb\nc\nd\ne\nf\ng\nh\n')
    commit(project, 'files')
    worktree = path.join(root, 'worktree')
    git(project, 'worktree', 'add', '-q', '-b', 'feature', worktree)
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  it('reads what a merge would bring in: commits, uncommitted and untracked files', async () => {
    write(path.join(worktree, 'kept.txt'), 'one\n2\nthree\n')
    write(path.join(worktree, 'src', 'new.ts'), 'export {}\n')
    commit(worktree, 'work')
    fs.rmSync(path.join(worktree, 'gone.txt'))
    write(path.join(worktree, 'notes', 'untracked.md'), '# Notes\n')
    // What the project folder's branch gained since does not come in.
    write(path.join(project, 'kept.txt'), 'one\ntwo\nthree\nfour\n')
    commit(project, 'meanwhile')

    const changes = await readChanges(context, [outer()])
    expect(changes.map((change) => change.path)).toEqual([
      'gone.txt',
      'kept.txt',
      'notes/untracked.md',
      'src/new.ts',
    ])
    expect(byPath(changes)).toEqual({
      'gone.txt': {
        path: 'gone.txt',
        oldPath: null,
        status: 'deleted',
        before: 'bye\n',
        after: null,
        omitted: null,
      },
      'kept.txt': {
        path: 'kept.txt',
        oldPath: null,
        status: 'modified',
        before: 'one\ntwo\nthree\n',
        after: 'one\n2\nthree\n',
        omitted: null,
      },
      'src/new.ts': {
        path: 'src/new.ts',
        oldPath: null,
        status: 'added',
        before: null,
        after: 'export {}\n',
        omitted: null,
      },
      'notes/untracked.md': {
        path: 'notes/untracked.md',
        oldPath: null,
        status: 'added',
        before: null,
        after: '# Notes\n',
        omitted: null,
      },
    })
  })

  it('reads nothing from a worktree that changed nothing', async () => {
    expect(await readChanges(context, [outer()])).toEqual([])
  })

  it('tells a renamed file where it was', async () => {
    git(worktree, 'mv', 'moved.md', 'docs.md')
    write(path.join(worktree, 'docs.md'), 'a\nb\nc\nd\ne\nf\ng\nh\ni\n')
    commit(worktree, 'rename')
    expect(await readChanges(context, [outer()])).toEqual([
      {
        path: 'docs.md',
        oldPath: 'moved.md',
        status: 'renamed',
        before: 'a\nb\nc\nd\ne\nf\ng\nh\n',
        after: 'a\nb\nc\nd\ne\nf\ng\nh\ni\n',
        omitted: null,
      },
    ])
  })

  it("reads an inner repository's changes under its path, and not its folder as the outer's", async () => {
    // Neither tracked nor ignored by the project's repository.
    const inner = makeRepository(path.join(project, 'inner'))
    const member = path.join(worktree, 'inner')
    git(inner, 'worktree', 'add', '-q', '-b', 'feature', member)
    write(path.join(member, 'README.md'), 'inner, changed\n')
    write(path.join(member, 'lib', 'added.ts'), 'export const x = 1\n')

    const changes = await readChanges(context, [
      outer(),
      { repository: inner, path: member, relativePath: 'inner' },
    ])
    expect(changes.map((change) => [change.path, change.status])).toEqual([
      ['inner/README.md', 'modified'],
      ['inner/lib/added.ts', 'added'],
    ])
    expect(byPath(changes)['inner/README.md']).toMatchObject({
      before: 'inner\n',
      after: 'inner, changed\n',
    })
  })

  it('leaves out the texts of binary files', async () => {
    write(path.join(worktree, 'image.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0d]))
    write(path.join(worktree, 'kept.txt'), Buffer.from([0x6f, 0x00, 0x6e, 0x65]))
    expect(byPath(await readChanges(context, [outer()]))).toEqual({
      'image.png': {
        path: 'image.png',
        oldPath: null,
        status: 'added',
        before: null,
        after: null,
        omitted: 'binary',
      },
      'kept.txt': {
        path: 'kept.txt',
        oldPath: null,
        status: 'modified',
        before: null,
        after: null,
        omitted: 'binary',
      },
    })
  })

  it("leaves out a file's texts past the limit of one file, and those of the files past the limit of all", async () => {
    write(path.join(worktree, 'a.txt'), '12345\n')
    write(path.join(worktree, 'b.txt'), `${'x'.repeat(40)}\n`)
    write(path.join(worktree, 'c.txt'), '123456789\n')
    write(path.join(worktree, 'd.txt'), '12\n')
    const changes = await readChanges(context, [outer()], { file: 20, total: 15 })
    expect(changes.map((change) => [change.path, change.omitted, change.after])).toEqual([
      ['a.txt', null, '12345\n'],
      ['b.txt', 'large', null],
      // 6 bytes of a.txt and 10 of c.txt would be past 15 bytes in all; 3 of d.txt are not.
      ['c.txt', 'large', null],
      ['d.txt', null, '12\n'],
    ])
  })

  it('lists a submodule without its text', async () => {
    makeRepository(path.join(worktree, 'module'))
    git(worktree, 'add', 'module')
    git(worktree, 'commit', '-q', '-m', 'module')
    expect(await readChanges(context, [outer()])).toEqual([
      {
        path: 'module',
        oldPath: null,
        status: 'added',
        before: null,
        after: null,
        omitted: 'submodule',
      },
    ])
  })

  it.skipIf(process.platform === 'win32')(
    "reads a symbolic link's target as its text",
    async () => {
      fs.symlinkSync('kept.txt', path.join(worktree, 'link'))
      expect(await readChanges(context, [outer()])).toEqual([
        {
          path: 'link',
          oldPath: null,
          status: 'added',
          before: null,
          after: 'kept.txt',
          omitted: null,
        },
      ])
    },
  )
})
