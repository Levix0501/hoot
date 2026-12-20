import { useMemo } from 'react'
import type { RemoteComputer } from '../../../shared/remote'
import { issueProjects, projectsOfIssueComputer, type IssueProject } from '../../lib/issue-projects'
import { useAppStore } from '../../store/app-store'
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
