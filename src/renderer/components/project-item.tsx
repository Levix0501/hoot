import {
  CopyIcon,
  FolderClosedIcon,
  FolderOpenIcon,
  GitBranchIcon,
  GitBranchPlusIcon,
  MoreHorizontalIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'
import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { isRemotePath } from '../../shared/remote'
import { api } from '../lib/api'
import { sessionsSummary, sessionState } from '../lib/session-state'
import { cn } from '../lib/utils'
import { focusAfterOverlay, isSessionRunning, useAppStore } from '../store/app-store'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { NewSessionMenuEntries } from './new-session-menu-entries'
import { NewWorktreeSessionButton } from './new-worktree-session-button'
import { PlaceCard, PlaceCardTrigger, PlaceLine, PlaceLineRoom, usePlace } from './place-sessions'
import { StateLight } from './state-light'
import { Badge } from './ui/badge'
import { CollapsibleTrigger } from './ui/collapsible'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SidebarMenuAction, SidebarMenuButton } from './ui/sidebar'

/**
 * The classes of a row's buttons that move them to the first of its two
 * lines, where its name is, from where they center on a one-line row.
 */
export const ON_FIRST_LINE = 'top-[5px] peer-data-[size=default]/menu-button:top-[5px]'

/** Hidden while a row's buttons show in its place. */
export const HIDDEN_UNDER_BUTTONS =
  'group-hover/menu-item:hidden group-has-focus-visible/menu-item:hidden group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:hidden'

/**
 * Room at the end of a row for its buttons while they show, two of them, or
 * `⋯` alone; it takes back the gap before it.
 */
export function ButtonsRoom({ one = false }: { one?: boolean }) {
  return (
    <span
      className={cn(
        '-ml-1.5 w-0 shrink-0',
        one
          ? 'group-hover/menu-item:w-6 group-has-focus-visible/menu-item:w-6 group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:w-6'
          : 'group-hover/menu-item:w-12 group-has-focus-visible/menu-item:w-12 group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:w-12',
      )}
      aria-hidden
    />
  )
}

/**
 * The branch checked out in a place, after its name and lighter, with a
 * branch icon in front; cut off before the name is.
 */
export function BranchNote({ branch, testId }: { branch: string; testId: string }) {
  return (
    <span className="ml-1.5 text-muted-foreground" data-user-text="" data-testid={testId}>
      <GitBranchIcon className="mr-0.5 inline size-3 align-[-1px]" />
      {branch}
    </span>
  )
}

/**
 * What a project's `⋯` menu and its context menu hold, the same in both: the
 * agents to start a session with in the project's own folder, and Terminal,
 * as a worktree's New Session ▸ lists them; New Worktree…, which opens the
 * New Worktree dialog; Reveal in Finder (File Explorer on Windows), but for
 * a project on another computer, and Copy Path, which gives the path there
 * for one that is; and Remove from list, which cannot be chosen while one of
 * the project's sessions runs, in its folder or any of its worktrees.
 * Another computer's project is not removed from here.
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
          <PlusIcon />
          New Session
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
        <GitBranchPlusIcon />
        New Worktree…
      </Item>
      {!remote && (
        <Item
          disabled={missing}
          onClick={() => api.revealProjectFolder(project.root)}
          data-testid={`${testId}-reveal`}
        >
          <FolderOpenIcon />
          Reveal in {api.fileManager}
        </Item>
      )}
      <Item
        onClick={() => api.copyProjectFolderPath(project.root)}
        data-testid={`${testId}-copy-path`}
      >
        <CopyIcon />
        Copy Path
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
            <Trash2Icon />
            Remove from list
          </Item>
        </>
      )}
    </>
  )
}

/**
 * A project's row in the sidebar, which is also the row of its own folder:
 * its name, and after it, lighter, the branch checked out in the folder, or
 * the abbreviated commit while HEAD is on no branch; whether the folder is
 * missing; under them, the sessions in the folder (see `PlaceLine`), which
 * a click there opens; and at its right end, the light of their most
 * pressing state, while the project is collapsed that of its worktrees'
 * sessions too. A click on the rest of the row expands or collapses the
 * project's worktrees, and while one of the folder's sessions is shown the
 * row is highlighted. Pointing at it, or moving the keyboard focus into it,
 * shows its `⋯` button in the light's place, which opens the same menu as a
 * right click, and right of it, unless the folder is missing, its `+`, which
 * starts a session in the folder as a worktree's `+` does in the worktree.
 * With more than one session in the folder, open or not, the pointer resting
 * on it opens the card of all of them (see `PlaceCard`).
 */
export function ProjectItem({
  project,
  expanded,
}: {
  project: Pick<Project, 'root' | 'name'>
  expanded: boolean
}) {
  const place = usePlace(project.root, null)
  const folder = useAppStore((state) => state.projectFolders[project.root])
  const missing = folder?.missing === true
  // The states of its sessions, in its own folder and any of its worktrees.
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => session.chatId === null && session.projectRoot === project.root)
        .map((session) => sessionState(session)),
    ),
  )
  // Expanded, its worktrees' rows show the light of their own sessions.
  const summary = expanded ? place.summary : sessionsSummary(states)
  const Folder = expanded ? FolderOpenIcon : FolderClosedIcon
  const [newSessionOpen, setNewSessionOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)

  return (
    <PlaceCard place={place} blocked={newSessionOpen || actionsOpen || contextOpen}>
      <ContextMenu onOpenChange={setContextOpen}>
        <ContextMenuTrigger
          render={<PlaceCardTrigger render={<div />} />}
          className="group/menu-item relative"
          data-scroll-scope=""
          data-testid="project-item"
          data-project-root={project.root}
          data-missing={missing}
        >
          <CollapsibleTrigger
            render={
              <SidebarMenuButton
                isActive={place.current}
                // Highlighted also while the pointer is on one of the buttons over it.
                className={cn(
                  'cursor-default group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground group-has-data-[sidebar=menu-action]/menu-item:pr-2',
                  place.twoLines && 'h-auto items-start py-[5px]',
                )}
                data-testid="project-item-button"
              />
            }
          >
            <Folder className={cn(place.twoLines && 'mt-0.5')} data-testid="project-folder-icon" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex min-w-0 items-center gap-1.5 leading-5">
                <span className="min-w-0 truncate" data-testid="project-name">
                  {project.name}
                  {folder !== undefined && folder.displayName !== '' && (
                    <BranchNote branch={folder.displayName} testId="project-branch" />
                  )}
                </span>
                {missing && (
                  <Badge variant="outline" className="shrink-0" data-testid="project-missing">
                    Missing
                  </Badge>
                )}
              </span>
              {place.twoLines && <PlaceLineRoom />}
            </span>
            {summary && (
              <>
                <StateLight
                  state={summary.state}
                  className={cn(place.twoLines && 'mt-1', HIDDEN_UNDER_BUTTONS)}
                  testId="project-light"
                />
                <span className="sr-only">{summary.description}</span>
              </>
            )}
            <ButtonsRoom one={missing} />
          </CollapsibleTrigger>
          {place.twoLines && <PlaceLine place={place} clickable />}

          <DropdownMenu onOpenChange={setActionsOpen}>
            <DropdownMenuTrigger
              render={
                <SidebarMenuAction
                  showOnHover
                  // The button pointed at stands out on the highlighted row.
                  className={cn(
                    'hover:bg-sidebar-foreground/10',
                    !missing && 'right-7',
                    place.twoLines && ON_FIRST_LINE,
                  )}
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

          {!missing && (
            <NewWorktreeSessionButton
              projectRoot={project.root}
              worktreePath={null}
              testId="project-new-session-agent"
              open={newSessionOpen}
              onOpenChange={setNewSessionOpen}
              render={
                <SidebarMenuAction
                  showOnHover
                  className={cn('hover:bg-sidebar-foreground/10', place.twoLines && ON_FIRST_LINE)}
                  aria-label={`New session in ${project.name}`}
                  data-testid="project-new-session-button"
                />
              }
            >
              <PlusIcon />
            </NewWorktreeSessionButton>
          )}
        </ContextMenuTrigger>

        <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
          <ProjectMenuEntries components={contextMenuParts} project={project} testId="context" />
        </ContextMenuContent>
      </ContextMenu>
    </PlaceCard>
  )
}
