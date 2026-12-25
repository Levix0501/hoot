import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { isWithin } from '../../shared/worktrees'
import type { Env } from '../env/env'
import { gitErrorMessage, runGit, type GitResult } from '../git/git'
import { deleteFolder } from '../worktrees/delete-folder'
import { git, type GitContext } from '../worktrees/repositories'
import { gitignoreFor, ignoring, section } from './gitignore'

/** The first commit may write many files: no short limit. */
const COMMIT_TIMEOUT = 10 * 60_000

const FIRST_COMMIT_MESSAGE = 'Initial commit'

/** A file over this many bytes is left out of the first commit: GitHub takes none of them. */
const LARGE_FILE = 100 * 1024 * 1024

/** The most the first commit holds, which takes it half a minute or so: more is no project's code. */
const MOST = { files: 50_000, bytes: 1024 ** 3 }

/** How many files are asked for their sizes at once. */
const SIZES_AT_ONCE = 256

export interface PrepareOptions extends GitContext {
  /**
   * The folders that hold all of the user's files, such as the home folder
   * and Downloads. Neither they nor the folders they are in become
   * repositories, which every folder in them would then belong to.
   */
  personalFolders: readonly string[]
  /** The most the first commit holds; less for the tests. */
  most?: { files: number; bytes: number }
}

/** Whether a folder is ready for worktrees; if not, why, or `null` where Hoot leaves it as it is. */
export type PreparedRepository = { ok: true } | { ok: false; message: string | null }

/**
 * Makes a project's folder ready for worktrees, which need a Git repository
 * with a commit: runs `git init` in one that is in no repository, gives it a
 * `.gitignore` unless it has one, and commits its files. A repository with a
 * commit stays as it is.
 *
 * Repositories inside the folder, which Git would record without their files,
 * and files over 100 MB are left out of the commit. A folder that holds more
 * than a project stays without a repository: one of the user's personal
 * folders, or one with more in it than `MOST`. One whose files cannot be
 * committed stays as it was.
 */
export async function prepareRepository(
  root: string,
  options: PrepareOptions,
): Promise<PreparedRepository> {
  const run = (...args: string[]) => git(options, ['-C', root, ...args])
  const dotGit = path.join(root, '.git')
  const inside = await run('rev-parse', '--is-inside-work-tree')
  const isRepository = inside.code === 0
  if (isRepository) {
    const commit = await run('rev-list', '-n', '1', '--all')
    // Nor is the repository of a folder this one is in any of its concern.
    if (commit.code !== 0 || commit.stdout.trim() !== '' || !(await exists(dotGit))) {
      return { ok: true }
    }
  } else if (!/not a git repository/i.test(inside.stderr) || (await exists(dotGit))) {
    // Also a repository that is broken, such as one whose Git directory is gone.
    return { ok: false, message: gitErrorMessage(inside) }
  }
  const personal = await Promise.all(
    options.personalFolders.map((folder) => fs.realpath(folder).catch(() => folder)),
  )
  const isDisk = path.dirname(root) === root
  if (isDisk || personal.some((folder) => isWithin(folder, root))) {
    return { ok: false, message: null }
  }
  const rules = await rulesFor(root, options)
  if (rules === null) return { ok: false, message: null }

  // What takes back each thing done, should a later one fail.
  const undo: Array<() => Promise<unknown>> = []
  try {
    if (rules.gitignore !== null) {
      const file = path.join(root, '.gitignore')
      await fs.writeFile(file, rules.gitignore, { flag: 'wx' })
      undo.push(() => fs.rm(file, { force: true }))
    }
    if (!isRepository) {
      undo.push(() => deleteFolder(dotGit))
      const named = await run('config', '--get', 'init.defaultBranch')
      expectDone(
        await run(...(named.code === 0 ? [] : ['-c', 'init.defaultBranch=main']), 'init', '-q'),
      )
    }
    if (rules.exclude !== '') {
      const file = await gitPath(root, options, 'info/exclude')
      undo.push(await restoring(file))
      await fs.mkdir(path.dirname(file), { recursive: true })
      await fs.appendFile(file, `\n${rules.exclude}`)
    }
    // What is staged stays so should the commit fail.
    undo.push(await restoring(await gitPath(root, options, 'index')))
    const env = { ...options.env, ...(await fallbackIdentity(root, options)) }
    for (const args of [
      ['add', '-A', '--', '.'],
      ['commit', '-q', '--allow-empty', '-m', FIRST_COMMIT_MESSAGE],
    ]) {
      expectDone(await runGit(options.git, ['-C', root, ...args], env, { timeout: COMMIT_TIMEOUT }))
    }
    return { ok: true }
  } catch (error) {
    for (const step of undo.toReversed()) await step().catch(() => undefined)
    return { ok: false, message: (error as Error).message }
  }
}

function expectDone(result: GitResult): void {
  if (result.code !== 0) throw new Error(gitErrorMessage(result))
}

async function exists(file: string): Promise<boolean> {
  return (await fs.lstat(file).catch(() => null)) !== null
}

/** Where a repository keeps a file of its own. */
async function gitPath(root: string, context: GitContext, file: string): Promise<string> {
  const args = ['-C', root, 'rev-parse', '--path-format=absolute', '--git-path', file]
  const result = await git(context, args)
  expectDone(result)
  return result.stdout.trim()
}

/** What puts a file back as it is now, also when it is not there. */
async function restoring(file: string): Promise<() => Promise<void>> {
  const before = await fs.readFile(file).catch(() => null)
  return () => (before === null ? fs.rm(file, { force: true }) : fs.writeFile(file, before))
}

/**
 * Who the first commit is by where Git cannot tell, as on a PC where it was
 * never told: the user's account there, as Git takes it by itself on a Mac.
 * Nothing where it can, or where the user has it ask instead.
 */
async function fallbackIdentity(root: string, context: GitContext): Promise<Env> {
  const run = (...args: string[]) => git(context, ['-C', root, ...args])
  if ((await run('var', 'GIT_COMMITTER_IDENT')).code === 0) return {}
  const asks = await run('config', '--type=bool', '--get', 'user.useConfigOnly')
  if (asks.stdout.trim() === 'true') return {}
  const { username } = os.userInfo()
  const name = (await run('config', '--get', 'user.name')).stdout.trim() || username
  const email =
    (await run('config', '--get', 'user.email')).stdout.trim() || `${username}@${os.hostname()}`
  return {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
  }
}

/** What leaves files out of a folder's first commit. */
interface Rules {
  /** The `.gitignore` to write; `null` for a folder that has one, which stays as it is. */
  gitignore: string | null
  /** What to leave out besides, for this repository alone; empty for nothing. */
  exclude: string
}

/**
 * What to leave out of a folder's first commit, told from its files without
 * writing anything in it: a temporary repository elsewhere, with the folder
 * as its working tree, lists them. `null` when there are too many of them,
 * or when they cannot be listed.
 */
async function rulesFor(root: string, context: PrepareOptions): Promise<Rules | null> {
  const most = context.most ?? MOST
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'hoot-new-repository-'))
  try {
    if ((await git(context, ['init', '-q', temporary])).code !== 0) return null
    const patterns = path.join(temporary, 'patterns')
    /** What `git add` would find in the folder with a `.gitignore`: files, and repositories, whose paths end in `/`. */
    const list = async (gitignore: string): Promise<string[] | null> => {
      await fs.writeFile(patterns, gitignore)
      const listed = await git(context, [
        '-C',
        root,
        `--git-dir=${path.join(temporary, '.git')}`,
        `--work-tree=${root}`,
        'ls-files',
        '--others',
        '--exclude-standard',
        `--exclude-from=${patterns}`,
        '-z',
      ])
      return listed.code === 0 ? listed.stdout.split('\0').filter((file) => file !== '') : null
    }

    const own = await exists(path.join(root, '.gitignore'))
    let gitignore = own ? '' : gitignoreFor([])
    let listed = await list(gitignore)
    if (listed !== null && !own && gitignoreFor(listed) !== gitignore) {
      gitignore = gitignoreFor(listed)
      listed = await list(gitignore)
    }
    if (listed === null) return null
    const repositories = listed.filter((file) => file.endsWith('/'))
    const files = listed.filter((file) => !file.endsWith('/'))
    if (files.length > most.files) return null
    const large = await largeFiles(root, files, most.bytes)
    if (large === null) return null

    const others = [
      ...(repositories.length > 0
        ? [section('Other repositories', repositories.map(ignoring))]
        : []),
      ...(large.length > 0 ? [section('Files over 100 MB', large.map(ignoring))] : []),
    ].join('\n')
    if (own) return { gitignore: null, exclude: others }
    return { gitignore: others === '' ? gitignore : `${gitignore}\n${others}`, exclude: '' }
  } finally {
    await deleteFolder(temporary)
  }
}

/** The files too large to commit; `null` when the others come to more than `most` bytes together. */
async function largeFiles(
  root: string,
  files: readonly string[],
  most: number,
): Promise<string[] | null> {
  const large: string[] = []
  let total = 0
  for (let start = 0; start < files.length; start += SIZES_AT_ONCE) {
    const some = files.slice(start, start + SIZES_AT_ONCE)
    const sizes = await Promise.all(
      some.map((file) =>
        fs.lstat(path.join(root, file)).then(
          (stats) => stats.size,
          // Gone meanwhile.
          () => 0,
        ),
      ),
    )
    for (const [index, size] of sizes.entries()) {
      if (size > LARGE_FILE) large.push(some[index]!)
      else total += size
    }
    if (total > most) return null
  }
  return large
}
