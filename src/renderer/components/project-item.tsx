import {
  Copy01Icon,
  Delete02Icon,
  Edit03Icon,
  EllipsisIcon,
  FolderOpenIcon,
  GitBranchPlusIcon,
  PlusSignIcon,
  WorkflowCircle05Icon,
} from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'
import { fileManagerName } from '../../shared/file-manager'
import type { Project } from '../../shared/ipc'
import { isRemotePath } from '../../shared/remote'
import { api } from '../lib/api'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { focusAfterOverlay, isSessionRunning, placeBranch, useAppStore } from '../store/app-store'
import { tabStrip } from '../store/session-order'
import { Icon } from './icon'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { NewSessionMenuEntries } from './new-session-menu-entries'
import { NewWorktreeSessionButton } from './new-worktree-session-button'
import { ProjectGlyph } from './project-glyph'
import { ScrollingText } from './scrolling-text'
import { Badge } from './ui/badge'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SidebarMenuAction, SidebarMenuButton } from './ui/sidebar'

/** Where a place's buttons stand in its row: centered on its first line, where its name is. */
export const BUTTON_TOP = 'top-[5px] peer-data-[size=default]/menu-button:top-[5px]'

/**
 * The class of a place's row, a project's or a worktree's: highlighted also
 * while the pointer is on one of the buttons over it. Its padding is the same
 * with them as without, as it is the name that makes room for them (see
 * `ButtonsRoom`).
 */
export const PLACE_ROW =
  'cursor-default group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground group-has-data-[sidebar=menu-action]/menu-item:pr-2'

/** The class of a place's row with its branch on a second line. */
export const TWO_LINES = 'h-auto items-start py-[5px]'

/**
 * Room at the end of a place's name for its row's buttons while they show:
 * for `⋯` and `+`, or `⋯` alone (`one`), and in a session's row (`session`),
 * for the session's own after them. It takes back the gap before it, so that
 * the first of them stands 6px after the name (see `buttonsRight`). The rest
 * of the time there is none, and the name runs on to the row's end.
 */
export function ButtonsRoom({
  one = false,
  session = false,
}: {
  one?: boolean
  session?: boolean
}) {
  return (
    <span
      className={cn(
        '-ml-1.5 w-0 shrink-0 group-hover/menu-item:w-(--room) group-has-focus-visible/menu-item:w-(--room) group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:w-(--room)',
        session
          ? one
            ? '[--room:--spacing(11)]'
            : '[--room:--spacing(16.5)]'
          : one
            ? '[--room:--spacing(6.5)]'
            : '[--room:--spacing(12)]',
      )}
      aria-hidden
    />
  )
}

/**
 * How far from a place's row's right end its buttons stand, in the room its
 * name makes for them (see `ButtonsRoom`): the last one, `+`, or `⋯` alone,
 * 2px before the session's own in a session's row, else at the row's padding;
 * the one before it 2px further left.
 */
export function buttonsRight(session: boolean): { last: string; first: string } {
  return session
    ? { last: 'right-6.5', first: 'right-12' }
    : { last: 'right-2', first: 'right-7.5' }
}

/**
 * A place's name, cut off at the end, or with `scrolling`, scrolling while
 * the pointer is on its row (see `ScrollingText`), and whatever marks it
 * beside it; under them, smaller and lighter, its branch, unless `branch`
 * is `null`; and under that, what `below` holds. The row's buttons are on
 * the name's line alone, where `room` keeps clear of them (see
 * `ButtonsRoom`): the branch shows as much with them as without.
 */
export function PlaceTitle({
  name,
  branch,
  marks,
  room,
  below,
  scrolling = false,
  testId,
}: {
  name: string
  branch: string | null
  marks?: ReactNode
  room?: ReactNode
  below?: ReactNode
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
        {room}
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
      {below}
    </span>
  )
}

/**
 * What a project's menus hold, the `⋯` menu and the context menu of its row,
 * and those of its name at the top of the sidebar and in the list of projects:
 * the agents to start a session with in the project's own folder, and Terminal,
 * as a worktree's New Session ▸ lists them; New Worktree…, which opens the
 * New Worktree dialog; Edit Project…, which opens the dialog that gives it
 * another name and icon; Reveal in Finder (File Explorer on Windows), but for
 * a project on another computer, and Copy Path, which gives the path there
 * for one that is; and Remove from list, which cannot be chosen while one of
 * the project's sessions runs, in its folder or any of its worktrees.
 * Another computer's project is neither edited nor removed from here.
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
 * The row of a project's own folder in the sidebar, whose first row names the
 * project: the branch checked out in the folder, or the abbreviated commit
 * while HEAD is on no branch; or where neither can be told, the project's icon
 * and name, and whether the folder is missing. A click on it shows a new tab in
 * the folder (see `NewTabPage`), and it is highlighted while one shows; the
 * rows of the project's sessions and worktrees are below it (see
 * `ProjectRows`). Pointing at it, or moving the keyboard focus into it, shows
 * its `⋯` button, which opens the same menu as a right click, and right of it,
 * unless the folder is missing, its `+`, which starts a session in the folder
 * as a worktree's `+` does in the worktree.
 */
export function ProjectItem({ project }: { project: Pick<Project, 'root' | 'name' | 'icon'> }) {
  const t = useMessages()
  const missing = useAppStore((state) => state.projectFolders[project.root]?.missing === true)
  const branch = useAppStore((state) => placeBranch(state, project.root, null))
  const current = useAppStore(
    ({ currentPage: page }) => page?.kind === 'new-tab' && tabStrip(page.folder) === project.root,
  )
  const showNewTab = useAppStore((state) => state.showNewTab)
  const right = buttonsRight(false)

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div />}
        className="group/menu-item relative"
        data-testid="project-item"
        data-project-root={project.root}
        data-missing={missing}
      >
        <SidebarMenuButton
          render={<button type="button" />}
          isActive={current}
          className={PLACE_ROW}
          onClick={() => showNewTab(project.root)}
          data-testid="project-item-button"
        >
          {branch === null ? (
            <ProjectGlyph icon={project.icon} />
          ) : (
            <Icon icon={WorkflowCircle05Icon} />
          )}
          <PlaceTitle
            name={branch ?? project.name}
            branch={null}
            marks={
              missing && (
                <Badge variant="outline" className="shrink-0" data-testid="project-missing">
                  {t.projects.missing}
                </Badge>
              )
            }
            room={<ButtonsRoom one={missing} />}
            testId="project"
          />
        </SidebarMenuButton>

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
                aria-label={t.common.moreActions(project.name)}
                data-testid="project-actions-button"
              />
            }
          >
            <Icon icon={EllipsisIcon} />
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
                aria-label={t.common.newSessionIn(project.name)}
                data-testid="project-new-session-button"
              />
            }
          >
            <Icon icon={PlusSignIcon} />
          </NewWorktreeSessionButton>
        )}
      </ContextMenuTrigger>

      <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
        <ProjectMenuEntries components={contextMenuParts} project={project} testId="context" />
      </ContextMenuContent>
    </ContextMenu>
  )
}
