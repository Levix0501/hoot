import { MoreHorizontalIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  parseRemotePath,
  remotePath,
  type RemoteComputer,
  type RemoteProject,
} from '../../shared/remote'
import { sessionsSummary, sessionState } from '../lib/session-state'
import { cn } from '../lib/utils'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { ProjectItem } from './project-item'
import { ProjectRows, SLIDING } from './project-rows'
import { GROUP_ACTION, GroupLabel, SummaryLight } from './sidebar-group-label'
import { Collapsible, CollapsibleContent } from './ui/collapsible'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SidebarGroup, SidebarGroupAction, SidebarGroupContent, SidebarMenu } from './ui/sidebar'
import { Spinner } from './ui/spinner'

/** Hidden while the group's button shows in its place, or its menu is open. */
const HIDDEN_UNDER_ACTION =
  'group-hover/title:hidden group-has-focus-visible/title:hidden group-has-[[data-popup-open]]/title:hidden'

const NOT_CONNECTED: Record<Exclude<RemoteComputer['connection'], 'connected'>, string> = {
  connecting: 'Connecting',
  offline: 'Offline',
  unpaired: 'Unpaired',
  'update-here': 'Update Hoot here',
  'update-there': 'Update Hoot there',
}

/**
 * The end of a computer's title: how its connection is going, unless it is
 * connected; then, while the group is collapsed and its projects have
 * sessions, the light of their most pressing state.
 */
function ComputerEnd({ computer, expanded }: { computer: RemoteComputer; expanded: boolean }) {
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter(
          (session) =>
            // Its chats' are the Chats tab's.
            session.chatId === null &&
            parseRemotePath(session.projectRoot)?.computerId === computer.id,
        )
        .map((session) => sessionState(session)),
    ),
  )
  if (computer.connection === 'connected') {
    // Its rows show the sessions themselves while it is expanded.
    const summary = expanded ? null : sessionsSummary(states)
    return summary && <SummaryLight summary={summary} testId="computer" />
  }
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
          disabled={
            computer.connection === 'connected' ||
            computer.connection === 'connecting' ||
            // Not until this computer's Hoot is updated, which starts it again.
            computer.connection === 'update-here'
          }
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
 * A project of another computer in its group, as a project of this one shows
 * in Projects: its row, which is also its own folder's, with its worktrees
 * below it while it is expanded, or a line saying it has no sessions.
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
  const expanded = useRemoteStore((state) => !state.collapsedRemoteProjects.has(root))
  const setRemoteProjectExpanded = useRemoteStore((state) => state.setRemoteProjectExpanded)
  return (
    <Collapsible
      render={<li />}
      open={expanded}
      onOpenChange={(open) => setRemoteProjectExpanded(root, open)}
      data-testid="remote-project"
      data-project-root={root}
    >
      <ProjectItem project={listed} expanded={expanded} />
      <ProjectRows project={listed} />
    </Collapsible>
  )
}

/**
 * Another computer's group in the sidebar's Projects tab, below this
 * computer's projects: its title, its name, which expands and collapses it
 * and tells how its connection is going, and whose `⋯` menu, also a right
 * click away, reconnects or removes it; then its projects, as it listed them
 * last, each with its sessions, faded while it is not connected.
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
                end={<ComputerEnd computer={computer} expanded={expanded} />}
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
                <RemoteProjectEntry key={project.root} computerId={computer.id} project={project} />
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
