import { useMemo } from 'react'
import { parseRemotePath, remoteId, type RemoteComputer } from '../../../shared/remote'
import { issueProjects, projectsOfIssueComputer, type IssueProject } from '../../lib/issue-projects'
import { currentSessionId, useAppStore } from '../../store/app-store'
import { useRemoteStore } from '../../store/remote-store'

const NO_COMPUTERS: RemoteComputer[] = []

/** The other computers added, as the window last heard of them. */
export function useComputers(): readonly RemoteComputer[] {
  return useRemoteStore((state) => state.remote?.computers ?? NO_COMPUTERS)
}

/** The projects issues can belong to, of this computer and of the others (see `issueProjects`). */
export function useIssueProjects(): IssueProject[] {
  const projects = useAppStore((state) => state.projects)
  const computers = useComputers()
  return useMemo(() => issueProjects(projects, computers), [projects, computers])
}

/** The projects an issue can be moved to: those of its own computer. */
export function useProjectsOfIssueComputer(issueId: number): IssueProject[] {
  const projects = useIssueProjects()
  return useMemo(() => projectsOfIssueComputer(projects, issueId), [projects, issueId])
}

/**
 * The project of what the main area shows, of this computer or another: an
 * issue's, or a session's but a chat's; `null` for none.
 */
export function useShownProjectId(): number | null {
  const computers = useComputers()
  return useAppStore((state) => {
    const page = state.currentPage
    if (page?.kind === 'issue' || page?.kind === 'issue-tab') {
      return state.issues.find((issue) => issue.id === page.issueId)?.projectId ?? null
    }
    const id = currentSessionId(state)
    const session = state.sessions.find((entry) => entry.id === id)
    if (!session || session.chatId !== null) return null
    const remote = parseRemotePath(session.projectRoot)
    if (remote === null) {
      return state.projects.find((project) => project.root === session.projectRoot)?.id ?? null
    }
    const computer = computers.find((candidate) => candidate.id === remote.computerId)
    const project = computer?.projects.find((candidate) => candidate.root === remote.path)
    return computer && project ? remoteId(computer.slot, project.id) : null
  })
}
