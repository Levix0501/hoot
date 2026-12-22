import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import type { ChangedRepository } from './changes'
import { readListing } from './listing'
import type { GitContext } from './repositories'
import { git, makeRepository, makeSandbox } from './test-support'

const commit = (directory: string) => {
  git(directory, 'add', '-A')
  git(directory, 'commit', '-q', '-m', 'files')
}

describe('readListing', () => {
  let root: string
  let context: GitContext
  let project: string

  /** Writes a file of the project, as changed `minute` minutes into a day. */
  const write = (file: string, minute = 0) => {
    const location = path.join(project, file)
    fs.mkdirSync(path.dirname(location), { recursive: true })
    fs.writeFileSync(location, `${file}\n`)
    const changedAt = new Date(2026, 0, 1, 0, minute)
    fs.utimesSync(location, changedAt, changedAt)
  }
  const own = (): ChangedRepository => ({ repository: project, path: project, relativePath: '' })
  const list = (...members: ChangedRepository[]) => readListing(context, project, members)

  beforeEach(() => {
    const sandbox = makeSandbox('hoot-listing-')
    root = sandbox.root
    context = sandbox.context
    project = makeRepository(path.join(root, 'project'))
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  it('lists the files Git does not ignore, tracked or not', async () => {
    write('.gitignore')
    fs.writeFileSync(path.join(project, '.gitignore'), 'dist/\n')
    write('src/app.ts')
    commit(project)
    write('dist/app.js')
    write('notes/计划 1.md')
    const { files } = await list(own())
    expect(files.toSorted()).toEqual(['.gitignore', 'README.md', 'notes/计划 1.md', 'src/app.ts'])
  })

  it('tells which of them changed, the last first, but not those deleted', async () => {
    write('src/a.ts')
    write('src/b.ts')
    write('gone.ts')
    commit(project)
    expect((await list(own())).changed).toEqual([])
    write('src/a.ts', 2)
    fs.appendFileSync(path.join(project, 'src', 'a.ts'), 'more\n')
    fs.utimesSync(path.join(project, 'src', 'a.ts'), 0, new Date(2026, 0, 1, 0, 2))
    write('new.ts', 3)
    write('older.ts', 1)
    fs.rmSync(path.join(project, 'gone.ts'))
    expect((await list(own())).changed).toEqual(['new.ts', 'src/a.ts', 'older.ts'])
  })

  it('tells what a worktree changed against the branch it goes into, committed or not', async () => {
    write('kept.ts')
    commit(project)
    const worktree = path.join(root, 'worktree')
    git(project, 'worktree', 'add', '-q', '-b', 'feature', worktree)
    fs.writeFileSync(path.join(worktree, 'committed.ts'), '')
    commit(worktree)
    fs.utimesSync(path.join(worktree, 'committed.ts'), 0, new Date(2026, 0, 1))
    fs.writeFileSync(path.join(worktree, 'untracked.ts'), '')
    const listing = await readListing(context, worktree, [
      { repository: project, path: worktree, relativePath: '' },
    ])
    expect(listing.changed).toEqual(['untracked.ts', 'committed.ts'])
    expect(listing.files.toSorted()).toEqual([
      'README.md',
      'committed.ts',
      'kept.ts',
      'untracked.ts',
    ])
  })

  it('lists the inner repositories by their paths, and leaves out one Git cannot read', async () => {
    fs.writeFileSync(path.join(project, '.gitignore'), '/inner/\n')
    commit(project)
    const inner = makeRepository(path.join(project, 'inner'))
    write('inner/lib/index.ts', 1)
    const members = [
      own(),
      { repository: inner, path: inner, relativePath: 'inner' },
      { repository: root, path: path.join(root, 'gone'), relativePath: 'gone' },
    ]
    const listing = await list(...members)
    expect(listing.files.toSorted()).toEqual([
      '.gitignore',
      'README.md',
      'inner/README.md',
      'inner/lib/index.ts',
    ])
    expect(listing.changed).toEqual(['inner/lib/index.ts'])
  })

  it('lists a repository inside it that Hoot does not know by none of its files', async () => {
    makeRepository(path.join(project, 'vendored'))
    expect((await list(own())).files).toEqual(['README.md'])
  })
})
