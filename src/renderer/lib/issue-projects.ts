import type { Project } from '../../shared/ipc'
import type { Issue } from '../../shared/issues'
import {
  parseRemoteId,
  parseRemotePath,
  remoteId,
  remotePath,
  type RemoteComputer,
} from '../../shared/remote'

/**
 * A project an issue can belong to, of this computer or of another, as the
 * window knows it.
 */
export interface IssueProject {
  /** Its id in the window (see `remoteId`). */
  id: number
  /** Its folder in the window (see `remotePath`). */
  root: string
  name: string
  /** The computer it is on; `null` for this one. */
  computer: RemoteComputer | null
}

/**
 * The projects issues can belong to: this computer's, in the order of its
 * list, then each other computer's, in the order the sidebar shows them.
 */
export function issueProjects(
  projects: readonly Project[],
  computers: readonly RemoteComputer[],
): IssueProject[] {
  return [
    ...projects.map(({ id, root, name }) => ({ id, root, name, computer: null })),
    ...computers.flatMap((computer) =>
      computer.projects.map((project) => ({
        id: remoteId(computer.slot, project.id),
        root: remotePath(computer.id, project.root),
        name: project.name,
        computer,
      })),
    ),
  ]
}

/**
 * The computer of an issue, a label or a project by its id in the window:
 * `null` for this computer's, `undefined` for one of a computer no longer
 * added.
 */
export function computerOfId(
  computers: readonly RemoteComputer[],
  id: number,
): RemoteComputer | null | undefined {
  const remote = parseRemoteId(id)
  if (remote === null) return null
  return computers.find((computer) => computer.slot === remote.slot)
}

/** Whether two ids in the window are of the same computer's issues, labels or projects. */
export function sameComputer(a: number, b: number): boolean {
  return (parseRemoteId(a)?.slot ?? 0) === (parseRemoteId(b)?.slot ?? 0)
}

/** The projects an issue can be moved to: those of its own computer. */
export function projectsOfIssueComputer(
  projects: readonly IssueProject[],
  issueId: number,
): IssueProject[] {
  return projects.filter((project) => sameComputer(project.id, issueId))
}

/**
 * What a project is called where projects of several computers show: with
 * its computer's name before it for another computer's, such as
 * "Mac mini · api-server".
 */
export function projectLabel(project: IssueProject): string {
  return project.computer === null ? project.name : `${project.computer.name} · ${project.name}`
}

/**
 * Where an issue's row and page say an issue is: its project, with its
 * computer's name before it for another computer's issue, or that computer's
 * name alone for one without a project; `null` for an issue of this computer
 * without a project, or of a computer no longer added.
 */
export function issuePlace(
  issue: Pick<Issue, 'id' | 'projectId'>,
  projects: readonly IssueProject[],
  computers: readonly RemoteComputer[],
): string | null {
  const project = projects.find(({ id }) => id === issue.projectId)
  if (project !== undefined) return projectLabel(project)
  return computerOfId(computers, issue.id)?.name ?? null
}

/** A project's folder as its computer knows it, as shown when the pointer rests on its name. */
export function projectFolder(project: IssueProject): string {
  return parseRemotePath(project.root)?.path ?? project.root
}
