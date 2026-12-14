import {
  FolderClosedIcon,
  FolderOpenIcon,
  GitBranchPlusIcon,
  MoreHorizontalIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { isRemotePath } from '../../shared/remote'
import { sessionsSummary, sessionState } from '../lib/session-state'
import { cn } from '../lib/utils'
import { focusAfterOverlay, isSessionRunning, useAppStore } from '../store/app-store'
import type { ChatMenuComponents } from './chat-agent-menu'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { NewSessionMenuEntries } from './new-session-menu-entries'
import { StateLight } from './state-light'
import { CollapsibleTrigger } from './ui/collapsible'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from './ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { SidebarMenuAction, SidebarMenuButton } from './ui/sidebar'

export const dropdownComponents: ChatMenuComponents = {
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
}

export const contextComponents: ChatMenuComponents = {
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
}

/**
 * What a project's `⋯` menu and its context menu hold, the same in both: the
 * agents to start a session with in the project's own folder, and Terminal,
 * as a worktree's New Session ▸ lists them; New Worktree…, which opens the
 * New Worktree dialog; and Remove from list, which cannot be chosen while one
 * of the project's sessions runs, in its folder or any of its worktrees.
 * Another computer's project has only the first.
 */
function ProjectMenuEntries({
  components,
  project,
  testId,
}: {
  components: MenuParts
  project: Pick<Project, 'root'>
  /** The prefix of the items' test ids, which tells the `⋯` menu from the context menu. */
  testId: string
}) {
  const removeProject = useAppStore((state) => state.removeProject)
  const openNewWorktreeDialog = useAppStore((state) => state.openNewWorktreeDialog)
  const runningHere = useAppStore((state) =>
    state.sessions.some(
      (session) => session.projectRoot === project.root && isSessionRunning(session),
    ),
  )
  const { Item, Separator, Sub, SubTrigger, SubContent } = components

  return (
    <>
      <Sub>
        <SubTrigger data-testid={`${testId}-new-local-session`}>
          <PlusIcon />
          New Local Session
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
      {!isRemotePath(project.root) && (
        <>
          <Item
            onClick={() => openNewWorktreeDialog(project.root)}
            data-testid={`${testId}-new-worktree`}
          >
            <GitBranchPlusIcon />
            New Worktree…
          </Item>
          <Separator />
          <Item
            variant="destructive"
            disabled={runningHere}
            onClick={() => void removeProject(project.root)}
            data-testid={`${testId}-remove-project`}
          >
            <Trash2Icon />
            Remove from list
          </Item>
        </>
      )}
    </>
  )
}

/**
 * A project's row in the sidebar: click it to expand or collapse the project.
 * It shows the project's name and, while the project is collapsed and has
 * sessions, in its own folder or its worktrees, at its right end, the light
 * of their most pressing state, as a worktree's row does. Pointing at it, or
 * moving the keyboard focus into it, shows its `⋯` and `+` buttons in the
 * light's place: `+` opens the New Worktree dialog, and `⋯` the same menu as
 * a right click. Another computer's project has no `+`.
 */
export function ProjectItem({
  project,
  expanded,
}: {
  project: Pick<Project, 'root' | 'name'>
  expanded: boolean
}) {
  const openNewWorktreeDialog = useAppStore((state) => state.openNewWorktreeDialog)
  // The states of its sessions, in its own folder and any of its worktrees.
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => session.projectRoot === project.root)
        .map((session) => sessionState(session)),
    ),
  )
  // Its rows show the sessions themselves while it is expanded.
  const summary = expanded ? null : sessionsSummary(states)

  const newWorktree = () => openNewWorktreeDialog(project.root)
  const Folder = expanded ? FolderOpenIcon : FolderClosedIcon
  const remote = isRemotePath(project.root)
  // While they show, its buttons take the room of two, or of `⋯` alone for another computer's.
  const buttonsRoom = remote
    ? 'group-hover/menu-item:w-6 group-has-focus-visible/menu-item:w-6 group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:w-6'
    : 'group-hover/menu-item:w-12 group-has-focus-visible/menu-item:w-12 group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:w-12'

  return (
    <ContextMenu>
      <ContextMenuTrigger
        className="group/menu-item relative"
        data-testid="project-item"
        data-project-root={project.root}
      >
        <CollapsibleTrigger
          render={
            <SidebarMenuButton
              // Highlighted also while the pointer is on one of the buttons over it.
              className="cursor-default group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground group-has-data-[sidebar=menu-action]/menu-item:pr-2"
              data-testid="project-item-button"
            />
          }
        >
          <Folder data-testid="project-folder-icon" />
          <span className="min-w-0 flex-1 truncate" data-testid="project-name">
            {project.name}
          </span>
          {summary && (
            <>
              <StateLight
                state={summary.state}
                // Hidden while the row's buttons show in its place.
                className="group-hover/menu-item:hidden group-has-focus-visible/menu-item:hidden group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:hidden"
                testId="project-light"
              />
              <span className="sr-only">{summary.description}</span>
            </>
          )}
          {/* Room for the row's buttons while they show, taking back the gap before it. */}
          <span className={cn('-ml-1.5 w-0 shrink-0', buttonsRoom)} aria-hidden />
        </CollapsibleTrigger>

        {!remote && (
          <SidebarMenuAction
            showOnHover
            className="right-1 hover:bg-sidebar-foreground/10"
            aria-label={`New worktree in ${project.name}`}
            onClick={newWorktree}
            data-testid="new-worktree-button"
          >
            <PlusIcon />
          </SidebarMenuAction>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuAction
                showOnHover
                className={cn('hover:bg-sidebar-foreground/10', remote ? 'right-1' : 'right-7')}
                aria-label={`More actions for ${project.name}`}
                data-testid="project-actions-button"
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-auto min-w-48"
            finalFocus={focusAfterOverlay}
          >
            <ProjectMenuEntries
              components={dropdownMenuParts}
              project={project}
              testId="project-actions"
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </ContextMenuTrigger>

      <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
        <ProjectMenuEntries components={contextMenuParts} project={project} testId="context" />
      </ContextMenuContent>
    </ContextMenu>
  )
}
