import { Terminal } from '@xterm/headless'
import { watchProgramStatus, type ProgramState } from '../../shared/program-status'
import type { WorktreeInfo } from '../../shared/worktrees'

/**
 * What the agent of a worktree's job, which runs in a session in the
 * project's own folder, is to do: merge the worktree, then delete it and its
 * branches (`merge`); or only delete it and its branches (`delete`).
 */
export type WorktreeJobKind = 'merge' | 'delete'

/** A branch a worktree has checked out in one of its repositories, which its job deletes with it. */
export interface WorktreeJobBranch {
  /** The repository's working directory in the project folder. */
  repository: string
  branch: string
}

/** A worktree's job as it starts, once its session is made. */
export interface WorktreeJob {
  kind: WorktreeJobKind
  /** The saved session in the project's own folder whose agent does the job. */
  savedSessionId: string
  projectRoot: string
  worktreePath: string
  /** The issue the worktree is for (see `worktreeIssue`); `null` when it is for none. */
  issueId: number | null
  /** The branches the job deletes with the worktree. */
  branches: WorktreeJobBranch[]
}

/** Follows what the program of a session reports of its status (see `watchProgramStatus`). */
export interface StatusFollower {
  /** Takes in the session's output, in the order it came. */
  write(data: string): void
  dispose(): void
}

export interface WorktreeJobsOptions {
  /** Closes the open sessions of a worktree (see `SessionManager.closeIn`). */
  closeSessionsIn(projectRoot: string, worktreePath: string): Promise<void>
  /** The saved session whose agent a session runs, if any. */
  savedSessionIdOf(sessionId: string): string | null
  /**
   * Follows the output of a session for what its program reports of its
   * status, calling `changed` whenever that changes (see `followProgramStatus`).
   */
  followStatus(changed: (status: ProgramState | null) => void): StatusFollower
  /** Makes an issue done, unless it is done or canceled already, or gone. */
  completeIssue(issueId: number): void
  /** Takes an issue whose work was thrown away out of progress (see `statusOnceDiscarded`), unless it is gone. */
  discardIssue(issueId: number): void
  /** Whether nothing is left of a deleted worktree (see `WorktreeService.nothingLeftOf`). */
  nothingLeftOf(worktreePath: string, branches: readonly WorktreeJobBranch[]): Promise<boolean>
  /** Closes the sessions of a saved session and deletes it for good. */
  deleteSession(savedSessionId: string): Promise<void>
}

interface RunningJob extends WorktreeJob {
  /** Whether the worktree is gone: Git no longer lists it, or its folder is missing. */
  gone: boolean
  /** What the program of the job's session last reported of its status; `null` before it did. */
  status: ProgramState | null
  /** The session whose output is followed for its status, with its follower. */
  followed: { sessionId: string; follower: StatusFollower } | null
  /** Whether the job is being checked for nothing being left, and whether to check again then. */
  checking: boolean
  checkAgain: boolean
}

/**
 * Whether a program is at rest: done or idle, rather than working, waiting
 * for the user, or stopped by an error, which the user is to see.
 */
function atRest(status: ProgramState | null): boolean {
  return status === 'done' || status === 'idle'
}

/**
 * Follows the jobs of worktrees, merges and deletions, whose agents run in
 * sessions in the projects' own folders, from the moment each starts:
 *
 * - As it starts, the worktree's open sessions close: none runs in the folder
 *   its agent is to delete, which Windows does not let go while a program
 *   works in it, and the worktree leaves the sidebar as soon as it is gone.
 * - Once the worktree is gone, as Git no longer lists it or its folder is
 *   missing, the sessions opened in it meanwhile close too; and the issue
 *   the worktree is of is done after a merge, and no longer in progress
 *   after a deletion.
 * - Once its agent then is at rest, and nothing is left of the worktree,
 *   neither its folder nor the branches the job deletes, the job's session
 *   is deleted. Anything left, such as a branch the agent did not delete,
 *   keeps the session, with what its agent said of it.
 *
 * A job ends there, or as soon as its session closes otherwise, as when the
 * user closes or archives it: what becomes of the worktree after that is
 * none of its business. Jobs are kept in memory only: those of a Hoot that
 * restarts while their agents run, as for an update, end with it.
 */
export class WorktreeJobs {
  /** By the id of each job's saved session. */
  private readonly jobs = new Map<string, RunningJob>()

  constructor(private readonly options: WorktreeJobsOptions) {}

  /** Follows a job from its start: the worktree's open sessions close. */
  start(job: WorktreeJob): void {
    this.end(this.jobs.get(job.savedSessionId))
    const running: RunningJob = {
      ...job,
      branches: [...job.branches],
      gone: false,
      status: null,
      followed: null,
      checking: false,
      checkAgain: false,
    }
    this.jobs.set(job.savedSessionId, running)
    this.closeSessionsIn(running)
  }

  /** Takes in a project's worktrees as Git lists them now: those of jobs it no longer lists are gone. */
  worktreesChanged(projectRoot: string, worktrees: readonly WorktreeInfo[]): void {
    for (const job of this.jobs.values()) {
      if (job.projectRoot !== projectRoot) continue
      const listed = worktrees.find((worktree) => worktree.path === job.worktreePath)
      if (listed === undefined || listed.missing) this.worktreeGone(job)
    }
  }

  /** Takes in a project's worktrees that were gone and cleaned up. */
  worktreesRemoved(projectRoot: string, worktreePaths: readonly string[]): void {
    for (const job of this.jobs.values()) {
      if (job.projectRoot === projectRoot && worktreePaths.includes(job.worktreePath)) {
        this.worktreeGone(job)
      }
    }
  }

  /** Takes in output of a session, which a job's is followed for what its agent reports of its status. */
  sessionData(sessionId: string, data: string): void {
    if (this.jobs.size === 0) return
    const savedSessionId = this.options.savedSessionIdOf(sessionId)
    const job = savedSessionId === null ? undefined : this.jobs.get(savedSessionId)
    if (job === undefined) return
    // Another session of its saved session took over, as when it was resumed:
    // what the program of the one before reports no longer counts.
    if (job.followed?.sessionId !== sessionId) {
      job.followed?.follower.dispose()
      job.status = null
      const follower = this.options.followStatus((status) => {
        if (job.followed?.follower === follower) this.statusChanged(job, status)
      })
      job.followed = { sessionId, follower }
    }
    job.followed.follower.write(data)
  }

  /** Takes in a session that closed: the job of its saved session, if any, ends. */
  sessionClosed(savedSessionId: string | null): void {
    if (savedSessionId !== null) this.end(this.jobs.get(savedSessionId))
  }

  /** Ends every job. */
  dispose(): void {
    for (const job of this.jobs.values()) this.end(job)
  }

  private runs(job: RunningJob): boolean {
    return this.jobs.get(job.savedSessionId) === job
  }

  private end(job: RunningJob | undefined): void {
    if (job === undefined || !this.runs(job)) return
    this.jobs.delete(job.savedSessionId)
    job.followed?.follower.dispose()
    job.followed = null
  }

  private closeSessionsIn(job: RunningJob): void {
    this.options
      .closeSessionsIn(job.projectRoot, job.worktreePath)
      .catch((error: unknown) =>
        console.error('Could not close the sessions of the worktree', job.worktreePath, error),
      )
  }

  private worktreeGone(job: RunningJob): void {
    if (job.gone) return
    job.gone = true
    // Those opened in it since the job started: it leaves the sidebar once none is open.
    this.closeSessionsIn(job)
    if (job.issueId !== null) {
      try {
        if (job.kind === 'merge') this.options.completeIssue(job.issueId)
        else this.options.discardIssue(job.issueId)
      } catch (error) {
        console.error('Could not update the issue of the worktree', job.issueId, error)
      }
    }
    this.check(job)
  }

  private statusChanged(job: RunningJob, status: ProgramState | null): void {
    if (!this.runs(job)) return
    job.status = status
    this.check(job)
  }

  /**
   * Deletes the job's session once the worktree is gone, its agent is at
   * rest, and nothing is left of the worktree; checked again when asked
   * again meanwhile.
   */
  private check(job: RunningJob): void {
    if (!job.gone || !atRest(job.status) || !this.runs(job)) return
    if (job.checking) {
      job.checkAgain = true
      return
    }
    job.checking = true
    void (async () => {
      try {
        do {
          job.checkAgain = false
          const nothingLeft = await this.options.nothingLeftOf(job.worktreePath, job.branches)
          // Unless its agent went back to work meanwhile, or the job ended.
          if (nothingLeft && atRest(job.status) && this.runs(job)) {
            this.end(job)
            await this.options.deleteSession(job.savedSessionId)
            return
          }
        } while (job.checkAgain && atRest(job.status) && this.runs(job))
      } finally {
        job.checking = false
      }
    })().catch((error: unknown) =>
      console.error('Could not finish the job of the worktree', job.worktreePath, error),
    )
  }
}

/**
 * Follows what the program of a session reports of its status, as its light
 * does, in a terminal of its own, which shows nothing and answers nothing:
 * the session's own terminals answer its questions.
 */
export function followProgramStatus(
  changed: (status: ProgramState | null) => void,
): StatusFollower {
  const terminal = new Terminal({ cols: 80, rows: 24, scrollback: 0, allowProposedApi: true })
  watchProgramStatus(terminal, changed)
  return {
    write: (data) => terminal.write(data),
    dispose: () => terminal.dispose(),
  }
}
