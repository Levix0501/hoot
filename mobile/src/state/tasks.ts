import { useMemo } from 'react'
import {
  workItems,
  workSections,
  type WorkItem,
  type WorkSections,
  type WorkSource,
} from '../../../src/renderer/store/work-items'
import type { Project } from '../../../src/shared/ipc'
import { worktreeIssue, type WorktreeInfo } from '../../../src/shared/worktrees'
import type { RemoteProject, Worktree } from '../remote/host'
import { useHoot, type ComputerView } from './store'

/**
 * A computer's tasks, as its Tasks page lists them (see the desktop's
 * `work-items.ts`): its issues, those handed to an agent by whose move it is,
 * from what it listed.
 */

/** A project as the desktop's lists take it, with what the phone is not told of it. */
function projectInfo(project: RemoteProject): Project {
  return { ...project, icon: null }
}

/** A worktree as the desktop's lists take it, with what the phone is not told of it. */
function worktreeInfo(worktree: Worktree): WorktreeInfo {
  return { ...worktree, deleting: false, locked: false, lockReason: null, innerMembers: [] }
}

function workSource(view: ComputerView): WorkSource {
  const offline = view.link !== 'connected'
  return {
    issues: view.issues ?? [],
    projects: (view.projects ?? []).map(projectInfo),
    worktrees: Object.fromEntries(
      Object.entries(view.worktrees).map(([root, worktrees]) => [
        root,
        worktrees.map(worktreeInfo),
      ]),
    ),
    sessions: Object.values(view.sessions).map((session) => ({
      ...session.signals,
      id: session.info.id,
      projectRoot: session.info.projectRoot,
      worktreePath: session.info.worktreePath,
      savedSessionId: session.info.savedSessionId,
      agentId: null,
      providerId: session.info.providerId,
      createdAt: session.createdAt,
      stateSince: null,
      toolId: session.info.toolId,
      status: session.info.status,
      exit: session.info.exit,
      offline,
    })),
    savedSessions: view.savedSessions,
    queued: view.queued ?? [],
    sending: view.sending,
  }
}

export function taskItems(view: ComputerView): WorkItem[] {
  return workItems(workSource(view))
}

export function useTaskSections(computerId: string | undefined): WorkSections | null {
  const view = useHoot((state) => (computerId === undefined ? undefined : state.views[computerId]))
  return useMemo(() => (view === undefined ? null : workSections(taskItems(view))), [view])
}

/** An issue's task, while the computer lists it as one. */
export function useTask(computerId: string, issueId: number): WorkItem | null {
  const view = useHoot((state) => state.views[computerId])
  return useMemo(
    () =>
      view === undefined
        ? null
        : (taskItems(view).find((item) => item.issue.id === issueId) ?? null),
    [view, issueId],
  )
}

/** The issue a worktree is for (see `worktreeIssue`), whose page a session there opens; `null` for none. */
export function issueOfWorktree(
  view: ComputerView,
  root: string,
  path: string | null,
): number | null {
  if (path === null) return null
  const worktree = view.worktrees[root]?.find((candidate) => candidate.path === path)
  return worktree === undefined ? null : worktreeIssue(worktree)
}
