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
 * The project with the root `root`, of `projects` and the projects
 * `computers` listed last; `null` while it is not listed.
 */
export function listedProject(
  projects: readonly Project[],
  computers: readonly RemoteComputer[],
  root: string,
): SidebarProject | null {
  const local = projects.find((project) => project.root === root)
  if (local) return { kind: 'local', root, project: local }
  const parsed = parseRemotePath(root)
  const computer = parsed && computers.find((candidate) => candidate.id === parsed.computerId)
  const project = computer?.projects.find((candidate) => candidate.root === parsed!.path)
  return computer && project ? remoteProject(computer, project) : null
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
  const listed = chosen === null ? null : listedProject(projects, computers, chosen)
  if (listed !== null) return listed
  const first = projects[0]
  if (first) return { kind: 'local', root: first.root, project: first }
  for (const computer of computers) {
    const project = computer.projects[0]
    if (project) return remoteProject(computer, project)
  }
  return null
}
