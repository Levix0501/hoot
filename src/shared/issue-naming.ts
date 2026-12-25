import type { IssuePriority } from './issues'

/**
 * Naming an issue the user writes in the New task form: once they wrote what
 * needs doing, they can have an agent of Hoot's give it a title, a priority
 * and a branch, from what they wrote alone. The agent runs in Hoot's main
 * process, once each time it is asked.
 */

/** An issue as an agent is asked to name it. */
export interface IssueNaming {
  /** The id of this time it is asked, by which it is stopped. */
  run: string
  /** The id of the agent of Hoot's that names it. */
  agentId: string
  /** The project of this computer's it is about; `null` for none. */
  projectId: number | null
  /** The title the user gave it, which its branch goes by as well; empty for none. */
  title: string
  /** What the user wrote, as Markdown. */
  description: string
}

/** What an agent named an issue. */
export interface IssueNames {
  title: string
  priority: IssuePriority
  /** `null` where it gave no branch an issue can have (see `isIssueBranchName`). */
  branch: string | null
}
