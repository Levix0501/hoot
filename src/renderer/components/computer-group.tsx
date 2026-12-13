import { FolderClosedIcon, MoreHorizontalIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react'
import type { RemoteComputer } from '../../shared/remote'
import { cn } from '../lib/utils'
import { focusAfterOverlay } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { GROUP_ACTION, GroupLabel } from './sidebar-group-label'
import { Collapsible, CollapsibleContent } from './ui/collapsible'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from './ui/sidebar'
import { Spinner } from './ui/spinner'

/** As the other groups slide open and closed (see `project-sidebar`). */
const SLIDING =
  'h-(--collapsible-panel-height) min-w-0 overflow-clip transition-[height] duration-200 ease-linear [overflow-clip-margin:2px] data-ending-style:h-0 data-starting-style:h-0 motion-reduce:duration-0'

/** Hidden while the group's button shows in its place, or its menu is open. */
const HIDDEN_UNDER_ACTION =
  'group-hover/title:hidden group-has-focus-visible/title:hidden group-has-[[data-popup-open]]/title:hidden'

const NOT_CONNECTED: Record<Exclude<RemoteComputer['connection'], 'connected'>, string> = {
  connecting: 'Connecting',
  offline: 'Offline',
  unpaired: 'Unpaired',
  incompatible: 'Incompatible',
}

/** The end of a computer's title: how its connection is going, unless it is connected. */
function ConnectionEnd({ computer }: { computer: RemoteComputer }) {
  if (computer.connection === 'connected') return null
  if (computer.connection === 'connecting') {
    return (
      <span className={cn('ml-auto flex size-3 shrink-0 items-center', HIDDEN_UNDER_ACTION)}>
        <Spinner className="size-3 text-muted-foreground" />
        <span className="sr-only">{NOT_CONNECTED.connecting}</span>
      </span>
    )
  }
  return (
    <span
      className={cn('ml-auto shrink-0 font-normal text-muted-foreground', HIDDEN_UNDER_ACTION)}
      data-testid="computer-connection"
    >
      {NOT_CONNECTED[computer.connection]}
    </span>
  )
}

/**
 * What a computer's `⋯` menu and its title's context menu hold: Reconnect,
 * or Pair Again… once the computer no longer knows this one; and Remove
 * Computer.
 */
function ComputerMenuEntries({
  components,
  computer,
}: {
  components: MenuParts
  computer: RemoteComputer
}) {
  const reconnectComputer = useRemoteStore((state) => state.reconnectComputer)
  const openAddComputer = useRemoteStore((state) => state.openAddComputer)
  const removeComputer = useRemoteStore((state) => state.removeComputer)
  const { Item, Separator } = components
  return (
    <>
      {computer.connection === 'unpaired' ? (
        <Item onClick={() => openAddComputer(computer)} data-testid="computer-pair-again">
          <RefreshCwIcon />
          Pair Again…
        </Item>
      ) : (
        <Item
          disabled={computer.connection === 'connected' || computer.connection === 'connecting'}
          onClick={() => reconnectComputer(computer.id)}
          data-testid="computer-reconnect"
        >
          <RefreshCwIcon />
          Reconnect
        </Item>
      )}
      <Separator />
      <Item
        variant="destructive"
        onClick={() => removeComputer(computer.id)}
        data-testid="computer-remove"
      >
        <Trash2Icon />
        Remove Computer
      </Item>
    </>
  )
}

/**
 * Another computer's group in the sidebar, below Projects: its title, its
 * name, which expands and collapses it and tells how its connection is
 * going, and whose `⋯` menu, also a right click away, reconnects or removes
 * it; then its projects, as it listed them last, faded while it is not
 * connected.
 */
function ComputerGroup({ computer }: { computer: RemoteComputer }) {
  const expanded = useRemoteStore((state) => !state.collapsedComputers.has(computer.id))
  const setComputerExpanded = useRemoteStore((state) => state.setComputerExpanded)
  return (
    <Collapsible
      render={<SidebarGroup />}
      open={expanded}
      onOpenChange={(open) => setComputerExpanded(computer.id, open)}
      data-testid="computer-group"
    >
      <div className="group/title">
        <ContextMenu>
          <ContextMenuTrigger
            render={
              <GroupLabel
                name={computer.name}
                expanded={expanded}
                end={<ConnectionEnd computer={computer} />}
                testId="computer"
              />
            }
          />
          <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
            <ComputerMenuEntries components={contextMenuParts} computer={computer} />
          </ContextMenuContent>
        </ContextMenu>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarGroupAction
                className={cn(GROUP_ACTION, 'data-popup-open:opacity-100')}
                aria-label={`More actions for ${computer.name}`}
                data-testid="computer-actions-button"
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
            <ComputerMenuEntries components={dropdownMenuParts} computer={computer} />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CollapsibleContent className={SLIDING}>
        <SidebarGroupContent
          className={cn(computer.connection !== 'connected' && 'opacity-50')}
          data-testid="computer-projects"
        >
          {computer.projects.length === 0 ? (
            <p className="px-2 py-1 text-sm text-muted-foreground">No projects</p>
          ) : (
            <SidebarMenu className="gap-px">
              {computer.projects.map((project) => (
                <SidebarMenuItem key={project.id}>
                  {/* A row to read only: the project's worktrees and sessions do not show yet. */}
                  <SidebarMenuButton
                    render={<div />}
                    className="cursor-default hover:bg-transparent hover:text-sidebar-foreground active:bg-transparent active:text-sidebar-foreground"
                    data-testid="remote-project"
                  >
                    <FolderClosedIcon />
                    <span className="min-w-0 flex-1 truncate">{project.name}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          )}
        </SidebarGroupContent>
      </CollapsibleContent>
    </Collapsible>
  )
}

const NO_COMPUTERS: RemoteComputer[] = []

/** A group for each computer added, in the order they were added. */
export function ComputerGroups() {
  const computers = useRemoteStore((state) => state.remote?.computers ?? NO_COMPUTERS)
  return computers.map((computer) => <ComputerGroup key={computer.id} computer={computer} />)
}
