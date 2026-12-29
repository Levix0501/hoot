import {
  Copy01Icon,
  Delete02Icon,
  Edit03Icon,
  FolderOpenIcon,
  GitBranchPlusIcon,
  PlusSignIcon,
} from '@hugeicons/core-free-icons'
import type { SavedSessionInfo } from '../../shared/chats'
import { fileManagerName } from '../../shared/file-manager'
import type { Project } from '../../shared/ipc'
import { isRemotePath } from '../../shared/remote'
import { api } from '../lib/api'
import { useMessages } from '../lib/messages'
import { isSessionRunning, placeBranch, useAppStore, type UiSession } from '../store/app-store'
import type { AnySession } from '../store/worktree-rows'
import { Icon } from './icon'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { NewSessionMenuEntries } from './new-session-menu-entries'
import { PlaceTitle } from './place-row'
import { PlaceSessions } from './place-sessions'
import { Badge } from './ui/badge'

/**
 * What a project's menus hold, the `⋯` menu and the context menu of its own
 * folder's title, and those of its name at the top of the sidebar and in the
 * list of projects: the agents to start a session with in the project's own
 * folder, and Terminal, as a worktree's New Session ▸ lists them; New
 * Worktree…, which opens the New Worktree dialog; Edit Project…, which opens
 * the dialog that gives it another name and icon; Reveal in Finder (File
 * Explorer on Windows), but for a project on another computer, and Copy Path,
 * which gives the path there for one that is; and Remove from list, which
 * cannot be chosen while one of the project's sessions runs, in its folder or
 * any of its worktrees. Another computer's project is neither edited nor
 * removed from here.
 */
export function ProjectMenuEntries({
  components,
  project,
  testId,
}: {
  components: MenuParts
  project: Pick<Project, 'root'>
  /** The prefix of the items' test ids, which tells the `⋯` menu from the context menu. */
  testId: string
}) {
  const t = useMessages()
  const removeProject = useAppStore((state) => state.removeProject)
  const openNewWorktreeDialog = useAppStore((state) => state.openNewWorktreeDialog)
  const startEditingProject = useAppStore((state) => state.startEditingProject)
  const missing = useAppStore((state) => state.projectFolders[project.root]?.missing === true)
  const runningHere = useAppStore((state) =>
    state.sessions.some(
      (session) => session.projectRoot === project.root && isSessionRunning(session),
    ),
  )
  const remote = isRemotePath(project.root)
  const { Item, Separator, Sub, SubTrigger, SubContent } = components

  return (
    <>
      <Sub>
        <SubTrigger data-testid={`${testId}-new-session`}>
          <Icon icon={PlusSignIcon} />
          {t.common.newSession}
        </SubTrigger>
        <SubContent className="w-auto min-w-56">
          <NewSessionMenuEntries
            components={components}
            projectRoot={project.root}
            worktreePath={null}
            testId="project-agent"
          />
        </SubContent>
      </Sub>
      <Item
        onClick={() => openNewWorktreeDialog(project.root)}
        data-testid={`${testId}-new-worktree`}
      >
        <Icon icon={GitBranchPlusIcon} />
        {t.common.newWorktree}
      </Item>
      {!remote && (
        <>
          <Item
            onClick={() => startEditingProject(project.root)}
            data-testid={`${testId}-edit-project`}
          >
            <Icon icon={Edit03Icon} />
            {t.projects.editMenu}
          </Item>
          <Item
            disabled={missing}
            onClick={() => api.revealProjectFolder(project.root)}
            data-testid={`${testId}-reveal`}
          >
            <Icon icon={FolderOpenIcon} />
            {t.common.revealIn(fileManagerName(api.platform))}
          </Item>
        </>
      )}
      <Item
        onClick={() => api.copyProjectFolderPath(project.root)}
        data-testid={`${testId}-copy-path`}
      >
        <Icon icon={Copy01Icon} />
        {t.common.copyPath}
      </Item>
      {!remote && (
        <>
          <Separator />
          <Item
            variant="destructive"
            disabled={runningHere}
            onClick={() => void removeProject(project.root)}
            data-testid={`${testId}-remove-project`}
          >
            <Icon icon={Delete02Icon} />
            {t.projects.removeFromList}
          </Item>
        </>
      )}
    </>
  )
}

/**
 * A project's own folder in the sidebar: its title, which is the branch
 * checked out in the folder, or the abbreviated commit while HEAD is on no
 * branch, or where neither can be told, the project's name, and whether the
 * folder is missing (see `PlaceTitle`); and under it the sessions there.
 */
export function ProjectItem({
  project: { root, name },
  sessions,
}: {
  project: Pick<Project, 'root' | 'name'>
  sessions: readonly AnySession<UiSession, SavedSessionInfo>[]
}) {
  const t = useMessages()
  const missing = useAppStore((state) => state.projectFolders[root]?.missing === true)
  const branch = useAppStore((state) => placeBranch(state, root, null))
  const project = { root }
  return (
    <li data-testid="project-item" data-project-root={root} data-missing={missing}>
      <PlaceTitle
        folder={{ projectRoot: root, worktreePath: null }}
        name={branch ?? name}
        missing={missing}
        marks={
          missing && (
            <Badge variant="outline" className="shrink-0" data-testid="project-missing">
              {t.projects.missing}
            </Badge>
          )
        }
        menu={
          <ProjectMenuEntries
            components={dropdownMenuParts}
            project={project}
            testId="project-actions"
          />
        }
        contextMenu={
          <ProjectMenuEntries components={contextMenuParts} project={project} testId="context" />
        }
        testId="project"
      />
      <PlaceSessions sessions={sessions} />
    </li>
  )
}
