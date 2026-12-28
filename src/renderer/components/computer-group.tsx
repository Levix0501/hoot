import { Delete02Icon, EllipsisIcon, ReloadIcon } from '@hugeicons/core-free-icons'
import { useMemo } from 'react'
import { messages } from '../../shared/i18n/messages'
import { remotePath, type RemoteComputer, type RemoteProject } from '../../shared/remote'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { focusAfterOverlay } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { Icon } from './icon'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { ProjectItem } from './project-item'
import { ProjectRows } from './project-rows'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
} from './ui/sidebar'
import { Spinner } from './ui/spinner'

/**
 * The class of the `⋯` button of a computer's title, centered on its text,
 * which shows only while the pointer is on the title's row or the keyboard
 * focus is in it, with an icon smaller than a row's. The row marks itself
 * `group/title`.
 */
const TITLE_ACTION =
  'top-1.5 right-1.5 opacity-0 group-hover/title:opacity-100 group-has-focus-visible/title:opacity-100 data-popup-open:opacity-100 [&>svg]:size-3.5'

/** Hidden while the title's button shows in its place, or its menu is open. */
const HIDDEN_UNDER_ACTION =
  'group-hover/title:hidden group-has-focus-visible/title:hidden group-has-[[data-popup-open]]/title:hidden'

/**
 * How a computer's connection is going, in words, unless it is connected;
 * `null` while it is.
 */
export function computerConnectionText(computer: RemoteComputer): string | null {
  return computer.connection === 'connected'
    ? null
    : messages().computers.states[computer.connection]
}

/** The end of a computer's title: how its connection is going, unless it is connected. */
function ComputerEnd({ computer }: { computer: RemoteComputer }) {
  const t = useMessages()
  if (computer.connection === 'connected') return null
  if (computer.connection === 'connecting') {
    return (
      <span className={cn('ml-auto flex size-3 shrink-0 items-center', HIDDEN_UNDER_ACTION)}>
        <Spinner className="size-3 text-muted-foreground" />
        <span className="sr-only">{t.computers.states.connecting}</span>
      </span>
    )
  }
  return (
    <span
      className={cn('ml-auto shrink-0 font-normal text-muted-foreground', HIDDEN_UNDER_ACTION)}
      data-testid="computer-connection"
    >
      {t.computers.states[computer.connection]}
    </span>
  )
}

/**
 * What a computer's menus hold, its title's `⋯` menu and context menu:
 * Reconnect, or Pair Again… once the computer no longer knows this one; and
 * Remove Computer.
 */
function ComputerMenuEntries({
  components,
  computer,
}: {
  components: MenuParts
  computer: RemoteComputer
}) {
  const t = useMessages()
  const reconnectComputer = useRemoteStore((state) => state.reconnectComputer)
  const openAddComputer = useRemoteStore((state) => state.openAddComputer)
  const removeComputer = useRemoteStore((state) => state.removeComputer)
  const { Item, Separator } = components
  return (
    <>
      {computer.connection === 'unpaired' ? (
        <Item onClick={() => openAddComputer(computer)} data-testid="computer-pair-again">
          <Icon icon={ReloadIcon} />
          {t.computers.pairAgainMenu}
        </Item>
      ) : (
        <Item
          disabled={
            computer.connection === 'connected' ||
            computer.connection === 'connecting' ||
            // Not until this computer's Hoot is updated, which starts it again.
            computer.connection === 'update-here'
          }
          onClick={() => reconnectComputer(computer.id)}
          data-testid="computer-reconnect"
        >
          <Icon icon={ReloadIcon} />
          {t.computers.reconnect}
        </Item>
      )}
      <Separator />
      <Item
        variant="destructive"
        onClick={() => removeComputer(computer.id)}
        data-testid="computer-remove"
      >
        <Icon icon={Delete02Icon} />
        {t.computers.removeComputer}
      </Item>
    </>
  )
}

/**
 * The title over the projects of another computer: its name, and unless it is
 * connected, how its connection is going. Its `⋯` menu, also a right click
 * away, reconnects or removes the computer; `finalFocus` is where the keyboard
 * focus goes as it closes.
 */
export function ComputerTitle({
  computer,
  finalFocus = focusAfterOverlay,
  className,
}: {
  computer: RemoteComputer
  finalFocus?: () => HTMLElement | boolean | null
  className?: string
}) {
  const t = useMessages()
  return (
    <div className="group/title relative shrink-0">
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <SidebarGroupLabel
              className={cn('gap-1.5', className)}
              data-testid="computer-label"
              data-computer-id={computer.id}
            />
          }
        >
          <span className="min-w-0 truncate" data-user-text="">
            {computer.name}
          </span>
          <ComputerEnd computer={computer} />
        </ContextMenuTrigger>
        <ContextMenuContent className="w-auto min-w-48" finalFocus={finalFocus}>
          <ComputerMenuEntries components={contextMenuParts} computer={computer} />
        </ContextMenuContent>
      </ContextMenu>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <SidebarGroupAction
              className={TITLE_ACTION}
              aria-label={t.common.moreActions(computer.name)}
              data-testid="computer-actions-button"
            />
          }
        >
          <Icon icon={EllipsisIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-auto min-w-48" finalFocus={finalFocus}>
          <ComputerMenuEntries components={dropdownMenuParts} computer={computer} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * A project of another computer, as a project of this one shows: its row,
 * which is also its own folder's, with the rows of its sessions and of its
 * worktrees below it.
 */
function RemoteProjectEntry({
  computerId,
  project,
}: {
  computerId: string
  project: RemoteProject
}) {
  const root = remotePath(computerId, project.root)
  const listed = useMemo(() => ({ root, name: project.name }), [root, project.name])
  return (
    <li data-testid="remote-project" data-project-root={root}>
      <ProjectItem project={{ ...listed, icon: project.icon }} />
      <ProjectRows project={listed} />
    </li>
  )
}

/**
 * Another computer's project, as the sidebar shows it while it is the one
 * chosen: under the computer's title, as a project of this computer shows,
 * faded while the computer is not connected.
 */
export function RemoteProjectPanel({
  computer,
  project,
}: {
  computer: RemoteComputer
  project: RemoteProject
}) {
  return (
    <SidebarGroup data-testid="computer-group">
      <ComputerTitle computer={computer} />
      <SidebarGroupContent
        className={cn(computer.connection !== 'connected' && 'opacity-50')}
        data-testid="computer-projects"
      >
        <SidebarMenu className="gap-px">
          <RemoteProjectEntry computerId={computer.id} project={project} />
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
