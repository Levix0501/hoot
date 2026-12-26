// Helpers for the unit tests of worktrees: repositories made with real git in
// a temporary directory.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { type Env, toEnv } from '../env/env'
import { gitEnvironment } from '../git/git'
import type { GitContext } from './repositories'

/**
 * Turns Git's own maintenance off, after what the environment sets already.
 * Git goes on with it in the background once a commit has returned, and its
 * lock file comes and goes while a test reads the repository.
 */
function withoutMaintenance(env: Env): Env {
  const index = Number(env.GIT_CONFIG_COUNT ?? 0)
  return {
    ...env,
    GIT_CONFIG_COUNT: String(index + 1),
    [`GIT_CONFIG_KEY_${index}`]: 'maintenance.auto',
    [`GIT_CONFIG_VALUE_${index}`]: 'false',
  }
}

/**
 * A temporary directory, with a home directory that has no Git configuration.
 * The git of the context reads no configuration of the system either, as the
 * tests' own git: Git for Windows's would have it check files out with
 * Windows line endings, which that git takes for changes.
 */
export function makeSandbox(prefix: string): { root: string; home: string; context: GitContext } {
  // The native realpath also writes out the short names of Windows folders,
  // such as RUNNER~1 in the temporary folder of GitHub's runners, as Hoot's
  // own realpath does.
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  const home = path.join(root, 'home')
  fs.mkdirSync(home)
  return {
    root,
    home,
    context: {
      git: 'git',
      env: withoutMaintenance({
        ...gitEnvironment({ PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home }),
        GIT_CONFIG_NOSYSTEM: '1',
      }),
    },
  }
}

/** Runs git as the tests' author and returns what it printed. */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: withoutMaintenance({
      ...toEnv(process.env),
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    }),
  }).trim()
}

/** A repository with one commit on `branch`, which is checked out. */
export function makeRepository(directory: string, branch = 'main'): string {
  fs.mkdirSync(directory, { recursive: true })
  git(directory, 'init', '-q', '-b', branch)
  fs.writeFileSync(path.join(directory, 'README.md'), `${path.basename(directory)}\n`)
  git(directory, 'add', '.')
  git(directory, 'commit', '-q', '-m', 'initial')
  return directory
}

/** Commits a file on a new branch, leaving the branch that was checked out checked out. */
export function addBranch(repository: string, branch: string): void {
  const current = git(repository, 'branch', '--show-current')
  git(repository, 'checkout', '-q', '-b', branch)
  fs.writeFileSync(path.join(repository, `${branch.replaceAll('/', '-')}.txt`), `${branch}\n`)
  git(repository, 'add', '.')
  git(repository, 'commit', '-q', '-m', branch)
  git(repository, 'checkout', '-q', current)
}

/**
 * The paths of a repository's linked worktrees and whether each is prunable.
 * The paths are written as Node.js writes them: Git writes them with `/`
 * also on Windows.
 */
export function linkedWorktrees(repository: string): Array<{ path: string; prunable: boolean }> {
  const entries: Array<{ path: string; prunable: boolean }> = []
  for (const field of git(repository, 'worktree', 'list', '--porcelain', '-z').split('\0')) {
    if (field.startsWith('worktree ')) {
      entries.push({ path: path.normalize(field.slice('worktree '.length)), prunable: false })
    } else if (field.startsWith('prunable') && entries.length > 0) {
      entries.at(-1)!.prunable = true
    }
  }
  return entries.slice(1)
}

export function branches(repository: string): string[] {
  return git(repository, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')
    .split('\n')
    .filter(Boolean)
}
