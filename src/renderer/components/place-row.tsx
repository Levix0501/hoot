import { EllipsisIcon, PlusSignIcon } from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'
import { folderKey, type PanelFolder } from '../../shared/files'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { focusAfterOverlay, markedStart, useAppStore } from '../store/app-store'
import { Icon } from './icon'
import { NewWorktreeSessionButton } from './new-worktree-session-button'
import { ScrollingText } from './scrolling-text'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SidebarMenuAction, SidebarMenuButton } from './ui/sidebar'
import { Spinner } from './ui/spinner'

/*
 * A place is where sessions run in a project: its own folder, or one of its
 * worktrees. The sidebar lists a project's sessions by place, each under the
 * branch checked out there (see `projectBranches`).
 */

/**
 * The class of a row of a place, its title or a session's: highlighted also
 * while the pointer is on one of the buttons over it. Its padding is the same
 * with them as without, as it is the name that makes room for them (see
 * `ButtonsRoom`).
 */
export const PLACE_ROW =
  'group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground group-has-data-[sidebar=menu-action]/menu-item:pr-2'

/** Where the first of a row's two buttons stands, before the one at the row's end. */
export const FIRST_BUTTON = 'right-7'

/**
 * Room at the end of a row's name for its button while that shows, or for
 * `both` of its two. It takes back the gap before it, so that the first of
 * them stands 6px after the name. The rest of the time there is none, and the
 * name runs on to the row's end.
 */
function ButtonsRoom({ both }: { both: boolean }) {
  return (
    <span
      className={cn(
        '-ml-1.5 w-0 shrink-0 group-hover/menu-item:w-(--room) group-has-focus-visible/menu-item:w-(--room) group-has-[[data-sidebar=menu-action][aria-expanded=true]]/menu-item:w-(--room)',
        both ? '[--room:--spacing(11.5)]' : '[--room:--spacing(5.5)]',
      )}
      aria-hidden
    />
  )
}

/**
 * A row's name, cut off at the end, where it scrolls while the pointer is on
 * the row (see `ScrollingText`), and whatever marks it beside it, clear of
 * the row's one button, or `both` of its two (see `ButtonsRoom`).
 */
export function PlaceRowName({
  name,
  marks,
  both = false,
  testId,
}: {
  name: string
  marks?: ReactNode
  both?: boolean
  testId: string
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <ScrollingText fade="1.25rem" data-user-text="" data-testid={testId}>
        {name}
      </ScrollingText>
      {marks}
      <ButtonsRoom both={both} />
    </span>
  )
}

/**
 * The title of a place, over the rows of its sessions: the branch checked out
 * there, and whatever marks it. It stays at the top of the list while they
 * scroll by under it, as they do not say their branch. A click on it shows
 * the page a session there is started from (see `StartPage`), and it is
 * highlighted while that shows; the rest of the time its name alone lights up
 * under the pointer. Pointing at it, or moving the keyboard focus into it,
 * shows its `⋯` button, which opens `menu`, that of a right click being
 * `contextMenu`; and at its end, unless the folder is missing, its `+`, whose
 * menu starts a session there with the agent chosen, or a Terminal session.
 * While the place is being deleted, it says so instead.
 */
export function PlaceTitle({
  folder,
  name,
  marks,
  missing,
  deleting = false,
  menu,
  contextMenu,
  testId,
}: {
  folder: PanelFolder
  name: string
  marks?: ReactNode
  missing: boolean
  deleting?: boolean
  menu: ReactNode
  contextMenu: ReactNode
  /** The prefix of the test ids of what it holds. */
  testId: string
}) {
  const t = useMessages()
  const current = useAppStore((state) => markedStart(state) === folderKey(folder))
  const showStart = useAppStore((state) => state.showStart)
  // In the middle of its row, and the button pointed at stands out on it, highlighted.
  const button =
    'top-0.5 hover:bg-sidebar-foreground/10 peer-data-[size=default]/menu-button:top-0.5'

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div />}
        // The rows fade out under it; high contrast knows no gradients.
        className="group/menu-item sticky top-0 z-10 forced-colors:bg-sidebar before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-bottom-1 before:-z-1 before:bg-linear-to-b before:from-sidebar before:from-68%"
        data-scroll-scope=""
        data-testid={`${testId}-title`}
      >
        <SidebarMenuButton
          render={<button type="button" />}
          isActive={current}
          className={cn(
            PLACE_ROW,
            'h-6 rounded-md text-xs font-medium',
            !current &&
              'text-muted-foreground group-hover/menu-item:bg-transparent hover:bg-transparent active:bg-transparent',
          )}
          onClick={() => showStart(folder)}
          data-testid={`${testId}-item-button`}
        >
          <PlaceRowName name={name} marks={marks} both={!missing} testId={`${testId}-name`} />
          {deleting && (
            <span
              className="flex shrink-0 items-center gap-1.5 font-normal"
              data-testid={`${testId}-deleting`}
            >
              {t.worktrees.deleting}
              <Spinner className="size-3" />
            </span>
          )}
        </SidebarMenuButton>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuAction
                showOnHover
                className={cn(button, !missing && FIRST_BUTTON)}
                aria-label={t.common.moreActions(name)}
                // Its label names the branch.
                data-user-text=""
                data-testid={`${testId}-actions-button`}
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
            {menu}
          </DropdownMenuContent>
        </DropdownMenu>

        {!missing && (
          <NewWorktreeSessionButton
            projectRoot={folder.projectRoot}
            worktreePath={folder.worktreePath}
            testId={`${testId}-new-session-agent`}
            render={
              <SidebarMenuAction
                showOnHover
                className={button}
                aria-label={t.common.newSessionIn(name)}
                data-user-text=""
                data-testid={`${testId}-new-session-button`}
              />
            }
          >
            <Icon icon={PlusSignIcon} />
          </NewWorktreeSessionButton>
        )}
      </ContextMenuTrigger>

      <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
        {contextMenu}
      </ContextMenuContent>
    </ContextMenu>
  )
}
