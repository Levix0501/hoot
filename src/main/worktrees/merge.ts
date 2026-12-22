import { BRANCHES_VARIABLE } from '../../shared/builtins'
import { shortBranchName } from '../git/git'
import { git, type GitContext } from './repositories'

/** A repository of a worktree whose branch a merge merges in the project folder. */
export interface MergeRepository {
  /** Its working directory in the project folder. */
  path: string
  /** The branch the worktree has checked out in it; `null` when that HEAD is on no branch. */
  branch: string | null
  /**
   * The branch checked out in the project folder, which the worktree's branch
   * is merged into; `null` when that HEAD is on no branch.
   */
  into: string | null
}

/** What a worktree's agent is asked to merge. */
export interface MergePlan {
  /** The name the worktree's row shows. */
  worktreeName: string
  /** The worktree's root. */
  worktreePath: string
  /** The issue the worktree is for (see `worktreeIssue`); `null` for none. */
  issueId: number | null
  /** The project repository first, then the inner repositories the worktree has members of. */
  repositories: MergeRepository[]
}

/**
 * The branch checked out in a working directory, or `null` when its HEAD is
 * on no branch, or Git cannot tell.
 */
export async function checkedOutBranch(
  context: GitContext,
  directory: string,
): Promise<string | null> {
  const result = await git(context, ['-C', directory, 'symbolic-ref', '-q', 'HEAD'])
  const ref = result.stdout.trim()
  return result.code === 0 && ref !== '' ? shortBranchName(ref) : null
}

/** What to merge into what in a repository, saying so for a HEAD on no branch. */
function repositoryMerge(repository: MergeRepository): string {
  const branch =
    repository.branch === null ? "the worktree's detached HEAD" : `\`${repository.branch}\``
  const into = repository.into === null ? 'the detached HEAD' : `\`${repository.into}\``
  return `${branch} into ${into} in ${repository.path}`
}

/**
 * What the agent of a worktree is asked, in a session in the worktree, to
 * merge it, unless the user wrote their own prompt for it: what to merge, in
 * place of its variable (see `mergeRequest`). How to merge, and what to do
 * about anything in the way, is the agent's to judge: Hoot neither says nor
 * checks.
 */
export const MERGE_PROMPT = `Merge this worktree into the project folder: ${BRANCHES_VARIABLE}.`

/** `BRANCHES_VARIABLE`, also as the user may type it, with spaces inside. */
const BRANCHES = /\{\{\s*branches\s*\}\}/g

/**
 * The merge prompt, as the user has it, for a worktree: with what to merge
 * wherever it has the variable for it, the worktree's branch into the branch
 * checked out in the project folder, in each of its repositories, with their
 * paths there.
 */
export function mergeRequest(prompt: string, plan: MergePlan): string {
  const merges = new Intl.ListFormat('en', { type: 'conjunction' }).format(
    plan.repositories.map(repositoryMerge),
  )
  // By a function, as a branch's name may hold what `replace` reads as a pattern, such as `$&`.
  return prompt.replace(BRANCHES, () => merges)
}
