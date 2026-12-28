import type { Project } from '../../shared/ipc'
import {
  parseRemotePath,
  remotePath,
  type RemoteComputer,
  type RemoteProject,
} from '../../shared/remote'
import { searchable } from '../../shared/search'
import { projectLabel } from './issue-projects'

/**
 * A project the sidebar can show, this computer's or another's, with its
 * root, another computer's as `remotePath` makes it.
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

/** The projects of a computer, `null` for this one, in their order there. */
export interface ProjectGroup {
  computer: RemoteComputer | null
  projects: SidebarProject[]
}

/**
 * The projects listed for what is typed to find one, `text`: those whose
 * names, or whose computers' names, hold it, of `projects`, this computer's,
 * and then of those each of `computers` listed last. Without anything typed,
 * they are all listed, and so is a computer that has none.
 */
export function projectGroups(
  projects: readonly Project[],
  computers: readonly RemoteComputer[],
  text = '',
): ProjectGroup[] {
  const typed = searchable(text.trim())
  const found = (computer: RemoteComputer | null, listed: SidebarProject[]) =>
    listed.filter(({ project: { name } }) =>
      searchable(projectLabel({ name, computer })).includes(typed),
    )
  const own = projects.map((project): SidebarProject => ({
    kind: 'local',
    root: project.root,
    project,
  }))
  return [
    { computer: null, projects: found(null, own) },
    ...computers.map((computer) => ({
      computer,
      projects: found(
        computer,
        computer.projects.map((project) => remoteProject(computer, project)),
      ),
    })),
  ].filter((group) => group.projects.length > 0 || (typed === '' && group.computer !== null))
}

/**
 * The project the sidebar shows, of `projects` and the projects `computers`
 * listed last: the one chosen, by its root, while it is listed, and else the
 * first of them all; `null` without any.
 */
export function projectShown(
  projects: readonly Project[],
  computers: readonly RemoteComputer[],
  chosen: string | null,
): SidebarProject | null {
  const listed = chosen === null ? null : listedProject(projects, computers, chosen)
  return listed ?? projectGroups(projects, computers).flatMap((group) => group.projects)[0] ?? null
}
