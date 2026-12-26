import { runGit } from '../git/git'
import { git, type GitContext } from './repositories'

/** Generous limits: a large worktree can take a while to check. */
const CHECK_TIMEOUT = 5 * 60_000
const CHECK_OUTPUT = 512 * 1024 * 1024

/** A member of a worktree, as checking what deleting the worktree would lose takes it. */
export interface CheckedMember {
  /** Its repository's working directory in the project folder. */
  repository: string
  /** The member's folder. */
  path: string
  /** Relative to the worktree's root, separated by `/`; empty for the outer member. */
  relativePath: string
  /** The branch it has checked out; `null` when its HEAD is on no branch. */
  branch: string | null
}

/**
 * Whether deleting a worktree, and the branches its members have checked
 * out, would lose work: in any member, changes that are not committed, or
 * commits that are not in what the project folder has checked out in the
 * member's repository. Commits count as in it when they are in its history,
 * or when merging them into it would change nothing, as after a squash
 * merge; that is told by Git 2.38 or later, and taken to be lost work by an
 * older one. What cannot be told counts as lost: nothing is deleted
 * unnoticed. What Git ignores, such as `node_modules`, is not work.
 */
export async function losesWork(
  context: GitContext,
  members: readonly CheckedMember[],
): Promise<boolean> {
  const inner = members.map((member) => member.relativePath).filter((relative) => relative !== '')
  for (const member of members) {
    if (await hasUncommittedChanges(context, member, nestedBelow(member.relativePath, inner))) {
      return true
    }
    if (!(await isMerged(context, member))) return true
  }
  return false
}

/**
 * Whether the work of a worktree is merged: commits were made in one of its
 * members, and deleting it would lose none of its work (see `losesWork`).
 * Not for one nothing was committed in, as while it is new, nor again while
 * more is changed or committed in it.
 */
export async function isWorkMerged(
  context: GitContext,
  members: readonly CheckedMember[],
): Promise<boolean> {
  return (await hasCommits(context, members)) && !(await losesWork(context, members))
}

/**
 * What Git's log of a worktree's HEAD says of a commit made there: by
 * `git commit`, `git cherry-pick`, `git revert` or `git am`, or by a merge
 * that was more than a fast-forward. Checking out a branch and catching up
 * with one make none.
 */
const COMMIT_MADE = '^(commit|cherry-pick|revert|am)( \\(|:)|: Merge made by '

/**
 * Whether commits were made in any member of a worktree, as Git's log of its
 * HEAD tells, which goes with the worktree; not when that cannot be told.
 */
export async function hasCommits(
  context: GitContext,
  members: readonly CheckedMember[],
): Promise<boolean> {
  for (const member of members) {
    const made = await git(context, [
      '-C',
      member.path,
      'rev-list',
      '--walk-reflogs',
      '--max-count=1',
      '--extended-regexp',
      `--grep-reflog=${COMMIT_MADE}`,
      'HEAD',
    ])
    if (made.code === 0 && made.stdout.trim() !== '') return true
  }
  return false
}

/**
 * The paths of the inner members inside the one at `relativePath`, relative
 * to it: all of them for the outer member, at ''.
 */
export function nestedBelow(relativePath: string, inner: readonly string[]): string[] {
  const prefix = relativePath === '' ? '' : `${relativePath}/`
  return inner
    .filter((candidate) => candidate.startsWith(prefix) && candidate !== relativePath)
    .map((candidate) => candidate.slice(prefix.length))
}

/**
 * The changed paths of `git status --porcelain=v1 -z` output, one per
 * changed file: a rename or copy is followed by the path it came from.
 */
export function changedPaths(output: string): string[] {
  const fields = output.split('\0')
  const paths: string[] = []
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index]!
    if (field.length < 4) continue
    paths.push(field.slice(3))
    if (/[RC]/.test(field.slice(0, 2))) index++
  }
  return paths
}

/**
 * Whether a member has changes that are not committed: modified, deleted or
 * staged tracked files, or untracked files that are not ignored, in it and
 * its submodules, leaving out the inner members inside it, which are
 * checked on their own. A member that cannot be checked has.
 */
async function hasUncommittedChanges(
  context: GitContext,
  member: CheckedMember,
  nested: readonly string[],
): Promise<boolean> {
  const result = await runGit(
    context.git,
    [
      '-C',
      member.path,
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
      '--ignore-submodules=none',
    ],
    context.env,
    { timeout: CHECK_TIMEOUT, maxBuffer: CHECK_OUTPUT },
  )
  if (result.code !== 0) return true
  return changedPaths(result.stdout).some(
    (file) =>
      !nested.some(
        (directory) => file.replace(/\/+$/, '') === directory || file.startsWith(`${directory}/`),
      ),
  )
}

/**
 * Whether what a member has checked out is in what the project folder has
 * checked out in the member's repository (see `losesWork`).
 */
async function isMerged(context: GitContext, member: CheckedMember): Promise<boolean> {
  const tip = await commitOf(
    context,
    member.branch === null ? member.path : member.repository,
    member.branch === null ? 'HEAD' : `refs/heads/${member.branch}`,
  )
  const target = await commitOf(context, member.repository, 'HEAD')
  if (tip === null || target === null) return false
  const ancestor = await git(context, [
    '-C',
    member.repository,
    'merge-base',
    '--is-ancestor',
    tip,
    target,
  ])
  if (ancestor.code === 0) return true
  // Merging it in would change nothing: what it changed is there already.
  const merged = await runGit(
    context.git,
    ['-C', member.repository, 'merge-tree', '--write-tree', target, tip],
    context.env,
    { timeout: CHECK_TIMEOUT },
  )
  if (merged.code !== 0) return false
  const tree = await commitOf(context, member.repository, `${target}^{tree}`)
  return tree !== null && merged.stdout.split('\n')[0]?.trim() === tree
}

/** The object a revision names in a repository, or `null` when Git cannot tell. */
async function commitOf(
  context: GitContext,
  directory: string,
  revision: string,
): Promise<string | null> {
  const result = await git(context, ['-C', directory, 'rev-parse', '--verify', '--quiet', revision])
  const id = result.stdout.trim()
  return result.code === 0 && id !== '' ? id : null
}
