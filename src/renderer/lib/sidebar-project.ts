import type { Project } from '../../shared/ipc'
import {
  parseRemotePath,
  remotePath,
  type RemoteComputer,
  type RemoteProject,
} from '../../shared/remote'

/**
 * A project the sidebar can show beside its column of projects, this
 * computer's or another's, with its root, another computer's as
 * `remotePath` makes it.
 */
export type SidebarProject =
  | { kind: 'local'; root: string; project: Project }
  | { kind: 'remote'; root: string; computer: RemoteComputer; project: RemoteProject }

/** Another computer's project, as the sidebar can show it. */
function remoteProject(computer: RemoteComputer, project: RemoteProject): SidebarProject {
  return { kind: 'remote', root: remotePath(computer.id, project.root), computer, project }
}

/**
 * The project the sidebar shows while Projects is chosen, of `projects` and
 * the projects `computers` listed last: the one chosen, by its root, while
 * it is listed; otherwise the first of this computer's, or without any, the
 * first of another computer's; `null` without any project.
 */
export function sidebarProjectOf(
  projects: readonly Project[],
  computers: readonly RemoteComputer[],
  chosen: string | null,
): SidebarProject | null {
  if (chosen !== null) {
    const local = projects.find((project) => project.root === chosen)
    if (local) return { kind: 'local', root: local.root, project: local }
    const parsed = parseRemotePath(chosen)
    const computer = parsed && computers.find((candidate) => candidate.id === parsed.computerId)
    const project = computer?.projects.find((candidate) => candidate.root === parsed!.path)
    if (computer && project) return remoteProject(computer, project)
  }
  const first = projects[0]
  if (first) return { kind: 'local', root: first.root, project: first }
  for (const computer of computers) {
    const project = computer.projects[0]
    if (project) return remoteProject(computer, project)
  }
  return null
}
