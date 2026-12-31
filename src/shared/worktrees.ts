import type { NewSessionOptions, SavedSessionInfo } from './chats'

/**
 * A worktree of a project: a linked worktree of the project's repository (its
 * outer member, whose directory is the worktree's root), together with the
 * linked worktrees of the project's inner repositories at the same relative
 * paths inside it (its inner members).
 */
export interface WorktreeInfo {
  /** The root directory, as Git records it. */
  path: string
  /** The branch the outer member has checked out, or `null` on a detached HEAD. */
  branch: string | null
  /** The branch, or on a detached HEAD the abbreviated commit. */
  displayName: string
  /**
   * The name the New Worktree dialog gave the worktree, which its row shows
   * instead of the branch; `null` for a worktree Hoot did not make that way.
   */
  name: string | null
  /**
   * The issue Hoot made the worktree for, to work on it (see
   * `worktreeIssue`), whose title the worktree goes by (see
   * `worktreeTitle`); `null` for a worktree Hoot did not make that way.
   */
  issueId: number | null
  /**
   * When the worktree was created, in milliseconds since the Unix epoch: when
   * Hoot made it for a named worktree, otherwise its folder's creation time.
   * `0` when it cannot be told, as for a folder that is gone.
   */
  createdAt: number
  /** The root directory no longer exists. */
  missing: boolean
  /**
   * Hoot is deleting the worktree, which it lists as it was when that began,
   * until it is gone or could not be deleted; nothing else is done with it
   * meanwhile.
   */
  deleting: boolean
  /** The outer member is locked with `git worktree lock`. */
  locked: boolean
  /** The reason Git recorded for the lock, if any. */
  lockReason: string | null
  /** The relative paths of the inner members, sorted. */
  innerMembers: string[]
}

/** Orders worktrees newest first, by creation time. */
export function compareWorktrees(a: WorktreeInfo, b: WorktreeInfo): number {
  return b.createdAt - a.createdAt || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
}

/** An inner repository as the new worktree dialog offers it. */
export interface NestedRepositoryOption {
  /** Its path relative to the project root. */
  relativePath: string
  /** Its local branches. */
  branches: string[]
  /** The branch checked out in its working directory, or `null` when detached. */
  current: string | null
  /** A repository without any commit is listed but cannot be included. */
  hasCommits: boolean
}

/**
 * A row of the tree, by folder, in which the new worktree dialog lists the
 * inner repositories it offers: a repository, or a folder that holds several.
 */
export interface NestedRepositoryNode {
  /** What the row shows: its path from the row it is under, of one or more folders. */
  label: string
  /** Its path relative to the project root. */
  relativePath: string
  /** The repository at that path; `null` for a folder that only holds repositories. */
  repository: NestedRepositoryOption | null
  /** The rows under it: the repositories inside it and the folders that hold them. */
  children: NestedRepositoryNode[]
}

/**
 * The inner repositories in a tree by folder, each folder's rows in the order
 * of their names. A folder with nothing but one repository or one folder in
 * it shares a row with that, as VS Code's Explorer shows a folder with only
 * one folder in it.
 */
export function nestedRepositoryTree(
  repositories: readonly NestedRepositoryOption[],
): NestedRepositoryNode[] {
  interface Folder {
    relativePath: string
    repository: NestedRepositoryOption | null
    children: Map<string, Folder>
  }
  const root: Folder = { relativePath: '', repository: null, children: new Map() }
  for (const repository of repositories) {
    let folder = root
    for (const name of repository.relativePath.split('/')) {
      let child = folder.children.get(name)
      if (!child) {
        const relativePath = folder === root ? name : `${folder.relativePath}/${name}`
        child = { relativePath, repository: null, children: new Map() }
        folder.children.set(name, child)
      }
      folder = child
    }
    folder.repository = repository
  }
  const rows = (folder: Folder): NestedRepositoryNode[] =>
    [...folder.children]
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, child]) => {
        let label = name
        let shown = child
        while (shown.repository === null && shown.children.size === 1) {
          const [[innerName, inner]] = shown.children
          label = `${label}/${innerName}`
          shown = inner
        }
        return {
          label,
          relativePath: shown.relativePath,
          repository: shown.repository,
          children: rows(shown),
        }
      })
  return rows(root)
}

/** The repositories of a row of the tree of inner repositories: its own and those under it. */
export function repositoriesIn(node: NestedRepositoryNode): NestedRepositoryOption[] {
  return [
    ...(node.repository === null ? [] : [node.repository]),
    ...node.children.flatMap(repositoriesIn),
  ]
}

/**
 * The base branch an inner repository starts from until one is picked for it
 * by hand: its branch named like the project's base branch, otherwise the
 * branch checked out in it, otherwise none.
 */
export function defaultNestedBase(
  repository: Pick<NestedRepositoryOption, 'branches' | 'current'>,
  projectBase: string | null,
): string | null {
  if (projectBase !== null && repository.branches.includes(projectBase)) return projectBase
  return repository.current
}

/**
 * Whether a path is a directory or inside it, its folders separated by `/`
 * or, as on Windows, by `\`.
 */
export function isWithin(file: string, directory: string): boolean {
  if (file === directory) return true
  const below = /[\\/]$/.test(directory) ? [directory] : [`${directory}/`, `${directory}\\`]
  return below.some((start) => file.startsWith(start))
}

/**
 * The worktree a new worktree is made from: the branch each of its members
 * has checked out, which the new worktree's members start from.
 */
export interface SourceWorktree {
  /** The branch its outer member has checked out, or `null` on a detached HEAD. */
  branch: string | null
  /** Its inner members, each with the branch it has checked out, or `null` on a detached HEAD. */
  innerMembers: Array<{ relativePath: string; branch: string | null }>
}

/** What the new worktree dialog of a project offers. */
export interface NewWorktreeOptions {
  /** The project repository's local branches. */
  branches: string[]
  /** The branch checked out in the main worktree, or `null` when detached. */
  current: string | null
  nested: NestedRepositoryOption[]
  /** The worktree the new one is made from, as Git lists it now; `null` when made from none. */
  source: SourceWorktree | null
}

/** What the new worktree dialog offers, or why the project cannot have a new worktree. */
export type NewWorktreeOptionsResult =
  | { ok: true; options: NewWorktreeOptions }
  | { ok: false; message: string }

/** What the new worktree dialog has chosen as it opens. */
export interface InitialWorktreeChoices {
  /** The project repository's base branch, or `null` when it is left to be picked. */
  base: string | null
  /**
   * Each inner repository the dialog offers, by its path relative to the
   * project root: whether it is included, and its base branch, or `null`
   * when that is left to be picked.
   */
  nested: Record<string, { included: boolean; base: string | null }>
}

/**
 * What the new worktree dialog has chosen as it opens. Made from a worktree,
 * the new one has the same members: each repository starts from the branch
 * that worktree's member of it has checked out, and the inner repositories it
 * has no member of are left out. Otherwise the project starts from the branch
 * checked out in the main worktree, and every inner repository with commits
 * is included, starting from its {@link defaultNestedBase}. A base branch that
 * cannot be told, as of a member on a detached HEAD, is left to be picked.
 */
export function initialWorktreeChoices(options: NewWorktreeOptions): InitialWorktreeChoices {
  const { source } = options
  const base = source === null ? options.current : localBranch(source.branch, options.branches)
  const nested = Object.fromEntries(
    options.nested.map((repository) => {
      const member = source?.innerMembers.find(
        (candidate) => candidate.relativePath === repository.relativePath,
      )
      const choice =
        source === null || member === undefined
          ? {
              included: source === null && repository.hasCommits,
              base: defaultNestedBase(repository, base),
            }
          : {
              included: repository.hasCommits,
              base: localBranch(member.branch, repository.branches),
            }
      return [repository.relativePath, choice]
    }),
  )
  return { base, nested }
}

/** The branch, when it is one of a repository's local branches; otherwise `null`. */
function localBranch(branch: string | null, branches: readonly string[]): string | null {
  return branch !== null && branches.includes(branch) ? branch : null
}

export interface CreateWorktreeRequest {
  projectRoot: string
  /** The name typed for the worktree; blank, or only spaces, for a random one. */
  name: string
  /** The agent to open a saved session with in the new worktree, by its id. */
  agentId: string
  /** The local branch of the project repository to start from. */
  base: string
  /** The inner repositories to include, each with the local branch to start from. */
  nested: Array<{ relativePath: string; base: string }>
  /** Optional first message and model/effort overrides for the session created in the worktree. */
  session?: NewSessionOptions
}

/** What creating the members of a worktree in their repositories came to. */
export type CreateWorktreeMembersResult =
  | {
      ok: true
      path: string
      /** Set when Git reported a problem (such as a failing hook) for a member it created. */
      warning: string | null
    }
  | {
      ok: false
      /**
       * `branch-exists`: a repository already has the branch, and nothing was
       * created. `failed`: Git could not create a member, and what was created
       * was undone.
       */
      reason: 'invalid' | 'branch-exists' | 'failed'
      message: string
    }

/** What the New Worktree dialog's create came to: the worktree, its branch and name, and its session. */
export type CreateWorktreeResult =
  | {
      ok: true
      path: string
      /** The branch of the new worktree. */
      branch: string
      /** The name of the new worktree: the one typed, or the random one when it was blank. */
      name: string
      /** The saved session opened in the new worktree. */
      session: SavedSessionInfo
      /** Set when Git reported a problem (such as a failing hook) for a member it created. */
      warning: string | null
    }
  | {
      ok: false
      /**
       * `branch-exists`: a repository already has the branch, and nothing was
       * created. `failed`: Git could not create a member, and what was created
       * was undone.
       */
      reason: 'invalid' | 'branch-exists' | 'failed'
      message: string
    }

/**
 * What creating a worktree for an issue came to: the worktree, on the
 * issue's branch, or why there is none.
 */
export type CreateIssueWorktreeResult =
  | {
      ok: true
      path: string
      branch: string
      /** Set when Git reported a problem (such as a failing hook) for a member it created. */
      warning: string | null
    }
  | {
      ok: false
      /**
       * `no-base`: the base branch of the project, or of an inner repository,
       * cannot be told, and nothing was created. `failed`: Git could not
       * create a member, and what was created was undone; the message has
       * Git's output. `invalid`: the request cannot be carried out, such as
       * for an issue that is no longer in the project.
       */
      reason: 'no-base' | 'failed' | 'invalid'
      message: string
    }

/**
 * What sending an issue to an agent came to: the new worktree created for
 * the issue and the saved session opened in it, or why it could not be sent.
 */
export type SendIssueToAgentResult =
  | {
      ok: true
      path: string
      branch: string
      /** The saved session opened in the new worktree, sent the issue as its first message. */
      session: SavedSessionInfo
      /** Set when Git reported a problem (such as a failing hook) for a member it created. */
      warning: string | null
    }
  | {
      ok: false
      reason: 'no-base' | 'failed' | 'invalid'
      message: string
    }

export type RemoveWorktreeResult = { ok: true } | { ok: false; message: string }

/**
 * What came of Merge for a worktree: the request to merge it `sent`, or to
 * be sent once its agent is at rest, to the session of its own agent that
 * runs; or the saved session whose agent merges it, which the window is to
 * `start`: one of its own, which Hoot sends the request once it is ready, or
 * one of the agent chosen made for it, with the request as its first
 * message. Or why it cannot be merged, as when the project folder or the
 * worktree is gone.
 */
export type MergeWorktreeResult =
  | { ok: true; merge: 'sent'; sessionId: string }
  | { ok: true; merge: 'start'; session: SavedSessionInfo }
  | { ok: false; message: string }

/**
 * Whether deleting a worktree, and the branches its members have checked
 * out, would lose work: changes that are not committed, or commits that are
 * not merged into what the project folder has checked out; or why that
 * cannot be told, as when the worktree is gone.
 */
export type WorktreeLossesResult = { ok: true; losesWork: boolean } | { ok: false; message: string }

/**
 * What came of deleting a worktree and the branches its members have checked
 * out: deleted, with what could not be deleted along with it, such as a
 * branch, if anything; not deleted, as it would lose work (see
 * `WorktreeLossesResult`) and that was not to be discarded; or not deleted,
 * as the message says.
 */
export type DeleteWorktreeResult =
  | { ok: true; warning?: string }
  | { ok: false; reason: 'loses-work' }
  | { ok: false; reason: 'failed'; message: string }

/**
 * A file a worktree changed, against the branch a merge would take it into:
 * in one of its repositories, its files now, committed or not, and those Git
 * does not ignore, against where its branch and that one parted.
 */
export interface WorktreeChange {
  /** Its path from the worktree's root, with `/` between folders, also in an inner repository. */
  path: string
  /** Where it was, from the worktree's root, when Git found it renamed; else `null`. */
  oldPath: string | null
  status: 'added' | 'deleted' | 'renamed' | 'modified'
  /** Its text where the branches parted; `null` where it was not there, or when left out. */
  before: string | null
  /** Its text now; `null` once it is gone, or when left out. */
  after: string | null
  /**
   * Why its text is left out: a binary file, one too large to show, or a
   * submodule, whose change is a commit; `null` when it is not.
   */
  omitted: 'binary' | 'large' | 'submodule' | null
}

/**
 * What a worktree changed (see `WorktreeChange`), and whether its work is
 * merged: commits were made in it, and deleting it would lose nothing. Or
 * why that cannot be told, as when the worktree is gone.
 */
export type WorktreeChangesResult =
  | { ok: true; files: WorktreeChange[]; merged: boolean }
  | { ok: false; message: string }

/**
 * The number of the issue a branch is one of, as Hoot named the branches of
 * issues before it recorded which issue a worktree is for: 12 for `issue-12`,
 * `issue-12-2` or `issue-12-login`; `null` for any other name.
 */
export function issueOfBranch(branch: string): number | null {
  const match = /^issue-([1-9]\d*)(?:-|$)/.exec(branch)
  if (match === null) return null
  const issueId = Number(match[1])
  return Number.isSafeInteger(issueId) ? issueId : null
}

/**
 * The issue a worktree is for: the one Hoot made it for, or for one Hoot
 * did not record, the one whose number its branch has, as Hoot named the
 * branches of issues before (see `issueOfBranch`); `null` for none.
 */
export function worktreeIssue(worktree: Pick<WorktreeInfo, 'issueId' | 'branch'>): number | null {
  if (worktree.issueId !== null) return worktree.issueId
  return worktree.branch === null ? null : issueOfBranch(worktree.branch)
}

/**
 * The name a worktree goes by wherever Hoot shows it: the name the New
 * Worktree dialog gave it; for one of an issue (see `worktreeIssue`), the
 * issue's title as it is now, which `issueTitle` gives while the issue is
 * one of the worktree's project; otherwise, as while that issue is gone or
 * has no title, its branch, or on a detached HEAD the abbreviated commit.
 */
export function worktreeTitle(
  worktree: Pick<WorktreeInfo, 'name' | 'displayName' | 'issueId' | 'branch'>,
  issueTitle: (issueId: number) => string | null,
): string {
  if (worktree.name !== null) return worktree.name
  const issueId = worktreeIssue(worktree)
  const title = issueId === null ? null : issueTitle(issueId)
  return title === null || title === '' ? worktree.displayName : title
}

/**
 * The worktree work on an issue goes on in, among the worktrees of the
 * project the issue belongs to: one whose folder exists, for the issue (see
 * `worktreeIssue`); the newest when there are several. `null` when there is
 * none.
 */
export function issueWorktree(
  worktrees: readonly WorktreeInfo[],
  issueId: number,
): WorktreeInfo | null {
  const candidates = worktrees.filter(
    (worktree) => !worktree.missing && worktreeIssue(worktree) === issueId,
  )
  return candidates.toSorted(compareWorktrees)[0] ?? null
}
