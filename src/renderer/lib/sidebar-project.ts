import type { Project } from '../../shared/ipc'
import {
  parseRemotePath,
  remotePath,
  type RemoteComputer,
  type RemoteProject,
} from '../../shared/remote'

/**
 * A project the sidebar can show, this computer's or another's, with its
 * root, another computer's as `remotePath` makes it.
 */
export type SidebarProject =
  | { kind: 'local'; root: string; project: Project }
  | { kind: 'remote'; root: string; computer: RemoteComputer; project: RemoteProject }

/** The projects, by whether their tabs show in the window's top row. */
export interface ProjectTabs {
  /** The project the sidebar shows, whose tab is the chosen one; `null` without any project. */
  shown: SidebarProject | null
  /** The projects with a tab, the one shown among them, in the order of the tabs. */
  tabs: SidebarProject[]
  /** Those whose tabs are hidden, in the same order. */
  hidden: SidebarProject[]
}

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
 * Which of `projects` and the projects `computers` listed last have a tab:
 * all but those with their roots in `hiddenRoots`, this computer's before
 * the others'. The sidebar shows the one chosen, by its root, while it is
 * listed; otherwise the first one with a tab, or with every tab hidden, the
 * first of them all. Whichever it shows has its tab.
 */
export function projectTabs(
  projects: readonly Project[],
  computers: readonly RemoteComputer[],
  chosen: string | null,
  hiddenRoots: ReadonlySet<string>,
): ProjectTabs {
  const listed: SidebarProject[] = [
    ...projects.map((project) => ({ kind: 'local' as const, root: project.root, project })),
    ...computers.flatMap((computer) =>
      computer.projects.map((project) => remoteProject(computer, project)),
    ),
  ]
  const shown =
    listed.find(({ root }) => root === chosen) ??
    listed.find(({ root }) => !hiddenRoots.has(root)) ??
    listed[0] ??
    null
  const isHidden = ({ root }: SidebarProject) => hiddenRoots.has(root) && root !== shown?.root
  return {
    shown,
    tabs: listed.filter((project) => !isHidden(project)),
    hidden: listed.filter(isHidden),
  }
}

/**
 * The project whose tab takes the place of that of the project `root` once
 * it is hidden: the next one, or that before the last; `null` for the only
 * one, which has none to give way to.
 */
export function tabAfterHiding(
  tabs: readonly SidebarProject[],
  root: string,
): SidebarProject | null {
  const at = tabs.findIndex((tab) => tab.root === root)
  return at === -1 ? null : (tabs[at + 1] ?? tabs[at - 1] ?? null)
}
