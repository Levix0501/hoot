import {
  CopyIcon,
  FolderClosedIcon,
  FolderOpenIcon,
  GitBranchPlusIcon,
  MoreHorizontalIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { isRemotePath } from '../../shared/remote'
import { api } from '../lib/api'
import { sessionsSummary, sessionState } from '../lib/session-state'
import { cn } from '../lib/utils'
import {
  currentSessionId,
  focusAfterOverlay,
  isSessionRunning,
  orderedSessions,
  useAppStore,
} from '../store/app-store'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { NewSessionMenuEntries } from './new-session-menu-entries'
import { NewWorktreeSessionButton } from './new-worktree-session-button'
import { SessionStack } from './place-sessions'
import { ScrollingText } from './scrolling-text'
import { StateLight } from './state-light'
import { Badge } from './ui/badge'
import { CollapsibleTrigger } from './ui/collapsible'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SidebarMenuAction, SidebarMenuButton } from './ui/sidebar'

/** Where a place's buttons stand in its row: centered on its first line, where its name is. */
export const BUTTON_TOP = 'top-[5px] peer-data-[size=default]/menu-button:top-[5px]'

/** Hidden while a row's buttons show in its place. */
export const HIDDEN_UNDER_BUTTONS =
  'group-hover/menu-item:hidden group-has-focus-visible/menu-item:hidden group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:hidden'

/**
 * The class of a place's row, a project's or a worktree's: highlighted also
 * while the pointer is on one of the buttons over it, which leave its light
 * where it is.
 */
export const PLACE_ROW =
  'cursor-default group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground group-has-data-[sidebar=menu-action]/menu-item:pr-2'

/** The class of a place's row with its branch on a second line. */
export const TWO_LINES = 'h-auto items-start py-[5px]'

/**
 * Room in a place's row for its buttons while they show, between its name
 * and its light, or the row's end without one: for two of them, or `⋯`
 * alone. It takes back the gap before it, so that the buttons stand 6px
 * after the name and 2px apart (see `buttonsRight`).
 */
export function ButtonsRoom({ one = false }: { one?: boolean }) {
  return (
    <span
      className={cn(
        '-ml-1.5 w-0 shrink-0',
        one
          ? 'group-hover/menu-item:w-6.5 group-has-focus-visible/menu-item:w-6.5 group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:w-6.5'
          : 'group-hover/menu-item:w-12 group-has-focus-visible/menu-item:w-12 group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:w-12',
      )}
      aria-hidden
    />
  )
}

/**
 * How far from a place's row's right end its buttons stand, in the room the
 * row makes for them (see `ButtonsRoom`): the last one, `+`, or `⋯` alone,
 * 6px before the light while the row shows one, else at the row's padding;
 * the one before it 2px further left.
 */
export function buttonsRight(lit: boolean): { last: string; first: string } {
  return lit ? { last: 'right-6.5', first: 'right-12' } : { last: 'right-2', first: 'right-7.5' }
}

/**
 * A place's name, cut off at the end, or with `scrolling`, scrolling while
 * the pointer is on its row (see `ScrollingText`), and whatever marks it
 * beside it; under them, smaller and lighter, its branch, unless `branch`
 * is `null`.
 */
export function PlaceTitle({
  name,
  branch,
  marks,
  scrolling = false,
  testId,
}: {
  name: string
  branch: string | null
  marks?: ReactNode
  scrolling?: boolean
  /** The prefix of the test ids of its name and branch. */
  testId: string
}) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="flex min-w-0 items-center gap-1.5 leading-5">
        {scrolling ? (
          <ScrollingText fade="1.25rem" data-user-text="" data-testid={`${testId}-name`}>
            {name}
          </ScrollingText>
        ) : (
          <span className="min-w-0 truncate" data-user-text="" data-testid={`${testId}-name`}>
            {name}
          </span>
        )}
        {marks}
      </span>
      {branch !== null && (
        <span
          className="truncate text-xs leading-4 text-muted-foreground"
          data-user-text=""
          data-testid={`${testId}-branch`}
        >
          {branch}
        </span>
      )}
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
 * its name and whether the folder is missing; under them, smaller and
 * lighter, the branch checked out in the folder, or the abbreviated commit
 * while HEAD is on no branch. A click on it expands or collapses the rows
 * below it, of the sessions in the folder and of its worktrees (see
 * `ProjectRows`). While it is collapsed, it stands for them: at its right
 * end, the agent icons of the sessions open in the project and the light
 * of their most pressing state, and while one of them is shown, it is
 * highlighted. Pointing at it, or moving the keyboard focus into it, shows
 * its `⋯` button, which opens the same menu as a right click, and right of
 * it, unless the folder is missing, its `+`, which starts a session in the
 * folder as a worktree's `+` does in the worktree: both left of the light,
 * in the place of the agent icons.
 */
export function ProjectItem({
  project,
  expanded,
}: {
  project: Pick<Project, 'root' | 'name'>
  expanded: boolean
}) {
  const folder = useAppStore((state) => state.projectFolders[project.root])
  const missing = folder?.missing === true
  // Its open sessions, in its own folder and its worktrees, in the order of the tabs.
  const sessions = useAppStore(
    useShallow((state) =>
      orderedSessions(state).filter(
        (session) => session.chatId === null && session.projectRoot === project.root,
      ),
    ),
  )
  const shown = useAppStore(currentSessionId)
  // Expanded, the rows below show the sessions themselves.
  const summary = expanded
    ? null
    : sessionsSummary(sessions.map((session) => sessionState(session)))
  const current = !expanded && sessions.some((session) => session.id === shown)
  const branch = folder === undefined || folder.displayName === '' ? null : folder.displayName
  const twoLines = branch !== null
  const right = buttonsRight(summary !== null)
  const Folder = expanded ? FolderOpenIcon : FolderClosedIcon

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div />}
        className="group/menu-item relative"
        data-testid="project-item"
        data-project-root={project.root}
        data-missing={missing}
      >
        <CollapsibleTrigger
          render={
            <SidebarMenuButton
              isActive={current}
              className={cn(PLACE_ROW, twoLines && TWO_LINES)}
              data-testid="project-item-button"
            />
          }
        >
          <Folder className={cn(twoLines && 'mt-0.5')} data-testid="project-folder-icon" />
          <PlaceTitle
            name={project.name}
            branch={branch}
            marks={
              missing && (
                <Badge variant="outline" className="shrink-0" data-testid="project-missing">
                  Missing
                </Badge>
              )
            }
            testId="project"
          />
          {!expanded && (
            <SessionStack
              sessions={sessions}
              className={cn(twoLines && 'h-5', HIDDEN_UNDER_BUTTONS)}
            />
          )}
          <ButtonsRoom one={missing} />
          {summary && (
            <>
              <StateLight
                state={summary.state}
                className={cn(twoLines && 'mt-1')}
                testId="project-light"
              />
              <span className="sr-only">{summary.description}</span>
            </>
          )}
        </CollapsibleTrigger>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuAction
                showOnHover
                // The button pointed at stands out on the highlighted row.
                className={cn(
                  'hover:bg-sidebar-foreground/10',
                  BUTTON_TOP,
                  missing ? right.last : right.first,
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
            render={
              <SidebarMenuAction
                showOnHover
                className={cn('hover:bg-sidebar-foreground/10', BUTTON_TOP, right.last)}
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
  )
}
