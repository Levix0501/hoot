import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runGit } from '../git/git'
import { removeTestFolder } from '../test-support'
import type { GitContext } from '../worktrees/repositories'
import { git, makeRepository, makeSandbox } from '../worktrees/test-support'
import { prepareRepository, type PrepareOptions } from './prepare-repository'

/** Everything in a folder, by its path in it, with what the files hold. */
function contents(at: string): Record<string, string | null> {
  const entries = fs.readdirSync(at, { recursive: true, withFileTypes: true })
  return Object.fromEntries(
    entries
      .map((entry) => path.join(entry.parentPath, entry.name))
      .toSorted()
      .map((file) => [
        path.relative(at, file),
        fs.statSync(file).isFile() ? fs.readFileSync(file, 'base64') : null,
      ]),
  )
}

/** The same, but for what Git keeps of files it was about to commit, which says nothing. */
const contentsThatCount = (at: string) =>
  Object.fromEntries(
    Object.entries(contents(at)).filter(([file]) => !/^\.git[\\/]objects/.test(file)),
  )

/** The files of the commit checked out, by their paths. */
const committed = (at: string) =>
  git(at, 'ls-tree', '-r', '-z', '--name-only', 'HEAD').split('\0').filter(Boolean)

describe('prepareRepository', () => {
  let root: string
  let home: string
  let context: GitContext

  beforeEach(() => {
    ;({ root, home, context } = makeSandbox('hoot-prepare-'))
  })

  afterEach(() => removeTestFolder(root))

  /** A new folder with these files, by their paths in it. */
  function folder(name: string, files: Record<string, string>): string {
    const at = path.join(root, name)
    fs.mkdirSync(at)
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(at, file)), { recursive: true })
      fs.writeFileSync(path.join(at, file), text)
    }
    return at
  }

  const prepare = (at: string, options: Partial<PrepareOptions> = {}) =>
    prepareRepository(at, { ...context, personalFolders: [home], ...options })

  const configure = (text: string) => fs.writeFileSync(path.join(home, '.gitconfig'), text)

  it('makes a folder a repository, with a .gitignore and its files in a first commit', async () => {
    const files = {
      'README.md': '# Readme\n',
      'package.json': '{}\n',
      'src/说明.txt': 'hi\n',
      '.env': 'SECRET=1\n',
      'node_modules/a/index.js': 'a\n',
      'dist/app.js': 'app\n',
    }
    const plain = folder('plain', files)

    expect(await prepare(plain)).toEqual({ ok: true })

    expect(committed(plain)).toEqual(['.gitignore', 'README.md', 'package.json', 'src/说明.txt'])
    expect(git(plain, 'log', '--format=%s')).toBe('Initial commit')
    expect(git(plain, 'branch', '--show-current')).toBe('main')
    // As after any commit, there are no changes; and no file was touched.
    expect(git(plain, 'status', '--porcelain')).toBe('')
    for (const [file, text] of Object.entries(files)) {
      expect(fs.readFileSync(path.join(plain, file), 'utf8')).toBe(text)
    }
  })

  it('makes an empty folder one too, and calls its branch as the user has new ones called', async () => {
    configure('[init]\n\tdefaultBranch = trunk\n')
    const empty = folder('empty', {})
    expect(await prepare(empty)).toEqual({ ok: true })
    expect(committed(empty)).toEqual(['.gitignore'])
    expect(git(empty, 'branch', '--show-current')).toBe('trunk')
  })

  it('goes by the .gitignore a folder has, and leaves it as it is', async () => {
    const own = 'secret.txt\n'
    const plain = folder('ignored', {
      '.gitignore': own,
      'README.md': '# Readme\n',
      'secret.txt': 'x',
    })
    // One that is empty is one too: the user's will.
    const empty = folder('all', { '.gitignore': '', '.env': 'SECRET=1\n' })

    expect(await prepare(plain)).toEqual({ ok: true })
    expect(await prepare(empty)).toEqual({ ok: true })

    expect(committed(plain)).toEqual(['.gitignore', 'README.md'])
    expect(fs.readFileSync(path.join(plain, '.gitignore'), 'utf8')).toBe(own)
    expect(committed(empty)).toEqual(['.env', '.gitignore'])
  })

  it('leaves a repository with a commit as it is, also with an unborn branch checked out', async () => {
    const repo = makeRepository(path.join(root, 'repo'))
    fs.writeFileSync(path.join(repo, 'new.txt'), 'new\n')
    const before = contents(repo)
    expect(await prepare(repo)).toEqual({ ok: true })
    expect(contents(repo)).toEqual(before)

    git(repo, 'switch', '-q', '--orphan', 'unborn')
    const unborn = contents(repo)
    expect(await prepare(repo)).toEqual({ ok: true })
    expect(contents(repo)).toEqual(unborn)
  })

  it('makes the first commit of a repository without one, on the branch it has checked out', async () => {
    const repo = folder('no-commits', { 'staged.txt': 'staged\n', 'other.txt': 'other\n' })
    git(repo, 'init', '-q', '-b', 'start')
    git(repo, 'add', 'staged.txt')

    expect(await prepare(repo)).toEqual({ ok: true })

    expect(git(repo, 'rev-list', '--count', 'start')).toBe('1')
    expect(committed(repo)).toEqual(['.gitignore', 'other.txt', 'staged.txt'])
    expect(git(repo, 'status', '--porcelain')).toBe('')
  })

  it('commits nothing to the repository of a folder that a project is in', async () => {
    const outer = folder('outer', { 'project/a.txt': 'a\n' })
    const project = path.join(outer, 'project')
    git(outer, 'init', '-q')
    const before = contents(outer)
    expect(await prepare(project)).toEqual({ ok: true })
    expect(contents(outer)).toEqual(before)
  })

  it('leaves out repositories inside the folder and files over 100 MB, and says so', async () => {
    const files = { 'README.md': '# Readme\n', 'data/list.csv': 'a,b\n' }
    const large = 101 * 1024 * 1024
    const make = (name: string, more: Record<string, string>) => {
      const at = folder(name, { ...files, ...more })
      makeRepository(path.join(at, 'libs', 'inner'))
      // One without a commit, which Git would not even add.
      fs.mkdirSync(path.join(at, 'libs', 'new'))
      fs.writeFileSync(path.join(at, 'libs', 'new', 'a.txt'), 'a\n')
      git(path.join(at, 'libs', 'new'), 'init', '-q')
      fs.closeSync(fs.openSync(path.join(at, 'data', 'model.bin'), 'w'))
      fs.truncateSync(path.join(at, 'data', 'model.bin'), large)
      return at
    }
    const plain = make('nested', {})
    const own = '*.log\n'
    const withOwn = make('nested-own', { '.gitignore': own })

    expect(await prepare(plain)).toEqual({ ok: true })
    expect(await prepare(withOwn)).toEqual({ ok: true })

    for (const at of [plain, withOwn]) {
      expect(committed(at)).toEqual(['.gitignore', 'README.md', 'data/list.csv'])
      expect(git(at, 'status', '--porcelain')).toBe('')
    }
    expect(fs.readFileSync(path.join(plain, '.gitignore'), 'utf8')).toMatch(
      /\n# Other repositories\n\/libs\/inner\/\n\/libs\/new\/\n\n# Files over 100 MB\n\/data\/model\.bin\n$/,
    )
    // The user's own stays: this repository alone knows.
    expect(fs.readFileSync(path.join(withOwn, '.gitignore'), 'utf8')).toBe(own)
    expect(fs.readFileSync(path.join(withOwn, '.git', 'info', 'exclude'), 'utf8')).toContain(
      '/libs/inner/\n',
    )
  })

  it("leaves the user's own folders and those they are in as they are, but not what is in them", async () => {
    const downloads = folder('downloads', { 'invoice.pdf': 'x', 'app/index.js': 'x\n' })
    const personalFolders = [home, downloads, path.join(root, 'gone')]
    const before = contents(root)
    for (const at of [downloads, home, root]) {
      expect(await prepare(at, { personalFolders })).toEqual({ ok: false, message: null })
    }
    expect(contents(root)).toEqual(before)

    expect(await prepare(path.join(downloads, 'app'), { personalFolders })).toEqual({ ok: true })
    // The home folder of someone who keeps their settings in a repository.
    const dotfiles = makeRepository(path.join(root, 'dotfiles'))
    expect(await prepare(dotfiles, { personalFolders: [dotfiles] })).toEqual({ ok: true })
  })

  it('leaves a folder with more in it than a project has as it is, not counting what it leaves out', async () => {
    const files = { 'a.txt': '12345', 'b.txt': '12345', 'node_modules/a/index.js': '12345' }
    const plain = folder('much', files)
    const before = contents(plain)
    const most = { files: 2, bytes: 10 }
    expect(await prepare(plain, { most: { ...most, files: 1 } })).toEqual({
      ok: false,
      message: null,
    })
    expect(await prepare(plain, { most: { ...most, bytes: 9 } })).toEqual({
      ok: false,
      message: null,
    })
    expect(contents(plain)).toEqual(before)
    expect(await prepare(plain, { most })).toEqual({ ok: true })
  })

  it('leaves a repository that is broken as it is, and says what Git says', async () => {
    const gone = folder('gone', { 'a.txt': 'a\n', '.git': 'gitdir: ../no-such-folder\n' })
    const empty = folder('empty-git', { 'a.txt': 'a\n' })
    fs.mkdirSync(path.join(empty, '.git'))
    for (const at of [gone, empty]) {
      const before = contents(at)
      // Its words for it differ between its versions.
      const asked = ['-C', at, 'rev-parse', '--is-inside-work-tree']
      const { stderr } = await runGit(context.git, asked, context.env)
      expect(stderr).toMatch(/^fatal: /)
      expect(await prepare(at)).toEqual({ ok: false, message: stderr.trim() })
      expect(contents(at)).toEqual(before)
    }
  })

  it('commits as the user of this computer where Git does not know who that is', async () => {
    // What Git takes for a name and an address it does not have.
    configure('[user]\n\tname =\n\temail =\n')
    const plain = folder('nobody', { 'a.txt': 'a\n' })
    expect(await prepare(plain)).toEqual({ ok: true })
    const { username } = os.userInfo()
    expect(git(plain, 'log', '--format=%an <%ae> %cn <%ce>')).toBe(
      `${username} <${username}@${os.hostname()}> ${username} <${username}@${os.hostname()}>`,
    )

    configure('[user]\n\tname = Ada\n\temail = ada@example.com\n')
    const known = folder('ada', { 'a.txt': 'a\n' })
    expect(await prepare(known)).toEqual({ ok: true })
    expect(git(known, 'log', '--format=%an <%ae>')).toBe('Ada <ada@example.com>')
  })

  it('takes back all it did when the first commit fails, and says why', async () => {
    // As someone has it who commits by different names, each set where it is used.
    configure('[user]\n\tuseConfigOnly = true\n')
    const plain = folder('failing', { 'README.md': '# Readme\n' })
    const repo = folder('failing-staged', { '.gitignore': '*.log\n', 'staged.txt': 'staged\n' })
    git(repo, 'init', '-q')
    git(repo, 'add', 'staged.txt')
    makeRepository(path.join(repo, 'inner'))
    for (const at of [plain, repo]) {
      const before = contentsThatCount(at)
      expect(await prepare(at)).toEqual({
        ok: false,
        message: expect.stringMatching(/user\.useConfigOnly|tell me who you are/i),
      })
      expect(contentsThatCount(at)).toEqual(before)
    }
    expect(git(repo, 'ls-files')).toBe('staged.txt')
  })
})
