import { ListTodoIcon, RepeatIcon, SquarePenIcon } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Project } from '../../shared/ipc'
import type { SidebarProject } from '../lib/sidebar-project'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import { isRoutinesPage, isTasksPage } from '../store/page-history'
import { ChatItem } from './chat-item'
import { RemoteProjectPanel } from './computer-group'
import { IssuesPanel } from './issues/issues-panel'
import { useShownProjectId } from './issues/use-issue-projects'
import { NeedsYouGroup } from './needs-you-group'
import { NewChatItem } from './new-chat-item'
import { ProjectItem } from './project-item'
import { ProjectRail } from './project-rail'
import { ProjectRows } from './project-rows'
import { SidebarResizeHandle } from './sidebar-resize-handle'
import { Collapsible } from './ui/collapsible'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from './ui/sidebar'
import { useSidebarProject } from './use-sidebar-project'

/**
 * A project in the sidebar: its row, which is also its own folder's, with
 * the rows of its sessions and of its worktrees below it while it is
 * expanded.
 */
function ProjectEntry({ project }: { project: Project }) {
  const expanded = useAppStore((state) => !state.collapsedProjects.has(project.id))
  const setProjectExpanded = useAppStore((state) => state.setProjectExpanded)
  return (
    <Collapsible
      render={<li />}
      open={expanded}
      onOpenChange={(open) => setProjectExpanded(project.id, open)}
      data-testid="project"
      data-project-root={project.root}
    >
      <ProjectItem project={project} expanded={expanded} />
      <ProjectRows project={project} />
    </Collapsible>
  )
}

/**
 * What the sidebar shows beside its column of projects while a project is
 * chosen there: the project, this computer's or another's, with its rows.
 */
function ProjectPanel({ shown }: { shown: SidebarProject | null }) {
  if (shown === null) return null
  if (shown.kind === 'remote') {
    return <RemoteProjectPanel computer={shown.computer} project={shown.project} />
  }
  return (
    <SidebarGroup>
      <SidebarMenu className="gap-px" data-testid="project-list">
        <ProjectEntry project={shown.project} />
      </SidebarMenu>
    </SidebarGroup>
  )
}

/** What the sidebar shows beside its column of projects while Chats is chosen: every chat, newest first. */
function ChatsPanel() {
  const chats = useAppStore((state) => state.chats)
  return (
    <SidebarGroup>
      {chats.length === 0 ? (
        <p className="px-2 py-1 text-sm text-muted-foreground" data-testid="no-chats">
          No chats
        </p>
      ) : (
        <SidebarMenu className="gap-px" data-testid="chat-list">
          {chats.map((chat) => (
            <ChatItem key={chat.id} chat={chat} />
          ))}
        </SidebarMenu>
      )}
    </SidebarGroup>
  )
}

/**
 * How far each of what the sidebar shows was scrolled when it, or the
 * sidebar, last left the window: each project's, by its root, Chats' and
 * Issues'.
 */
const scrollTops = new Map<string, number>()

/**
 * What the sidebar shows beside its column of projects, which scrolls by
 * itself and comes back scrolled as it was, before the window paints it,
 * when it is chosen again or the sidebar comes back after the settings took
 * its place. Each of them has a list of its own (see `SidebarPanel`).
 */
function PanelList({
  scrollKey,
  className,
  testId,
  children,
}: {
  scrollKey: string
  className?: string
  testId: string
  children: ReactNode
}) {
  const listRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    list.scrollTop = scrollTops.get(scrollKey) ?? 0
    // Read before React takes the list out of the window.
    return () => {
      scrollTops.set(scrollKey, list.scrollTop)
    }
  }, [scrollKey])
  return (
    <SidebarContent ref={listRef} className={cn('min-h-0 flex-1', className)} data-testid={testId}>
      {children}
    </SidebarContent>
  )
}

/**
 * What the column of projects chose, beside it, taking the rest of the
 * sidebar's height: a project with its rows, the chats, or the issues.
 */
function SidebarPanel() {
  const tab = useAppStore((state) => state.sidebarTab)
  const shown = useSidebarProject()
  const key = tab === 'projects' ? `project:${shown?.root ?? ''}` : tab
  return (
    <PanelList
      key={key}
      scrollKey={key}
      // A row the keyboard focus scrolls into view shows below the issues' header over the rows.
      className={cn(tab === 'issues' && 'scroll-pt-7')}
      testId={`sidebar-panel-${tab}`}
    >
      {tab === 'projects' ? (
        <ProjectPanel shown={shown} />
      ) : tab === 'chats' ? (
        <ChatsPanel />
      ) : (
        <IssuesPanel />
      )}
    </PanelList>
  )
}

/**
 * The sidebar's first row, above New chat: opens the Tasks page, where
 * needs are said and become issues.
 */
function TasksItem() {
  const showTasks = useAppStore((state) => state.showTasks)
  const selected = useAppStore((state) => isTasksPage(state.currentPage))
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={selected}
        onClick={() => showTasks()}
        data-testid="sidebar-tasks"
      >
        <ListTodoIcon />
        <span>Tasks</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/**
 * The sidebar's New issue row, below New chat: opens the new issue dialog
 * for the project of what the main area shows.
 */
function NewIssueItem() {
  const openNewIssue = useAppStore((state) => state.openNewIssue)
  const projectId = useShownProjectId()
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        // Pressing it leaves the keyboard focus where it is, which the dialog gives back.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => openNewIssue(projectId)}
        data-testid="sidebar-new-issue"
      >
        <SquarePenIcon />
        <span>New issue</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** The sidebar's Routines row, below New issue: opens the repeatable routines page. */
function RoutinesItem() {
  const showRoutines = useAppStore((state) => state.showRoutines)
  const selected = useAppStore((state) => isRoutinesPage(state.currentPage))
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={selected}
        onClick={() => showRoutines()}
        data-testid="sidebar-routines"
      >
        <RepeatIcon />
        <span>Routines</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

export function ProjectSidebar() {
  return (
    // Slides out of the window when collapsed, and back in when expanded. In
    // each of its rows, the icon, the name and what follows are 6px apart.
    <Sidebar aria-label="Sidebar" className="**:data-[sidebar=menu-button]:gap-1.5">
      {/*
        The sidebar's part of the window's top row, which drags the window.
        The traffic lights and the navigation sit on it. It reaches over the
        sidebar's right border, so that the line drags the window too.
      */}
      <SidebarHeader className="-mr-px h-11.5 shrink-0 [app-region:drag]" />
      {/* The column of projects, and beside it what it chose. */}
      <div className="flex min-h-0 flex-1">
        <ProjectRail />
        <div className="flex min-w-0 flex-1 flex-col">
          <SidebarGroup className="shrink-0">
            <SidebarMenu className="gap-px">
              <TasksItem />
              <NewChatItem />
              <NewIssueItem />
              <RoutinesItem />
            </SidebarMenu>
          </SidebarGroup>
          {/*
            Between the rows of every project and what the column chose, from
            edge to edge, as above Needs you.
          */}
          <SidebarSeparator className="mx-0 shrink-0" />
          <SidebarPanel />
          {/* Below, so that the rows above stay where they are as it comes and goes. */}
          <NeedsYouGroup />
        </div>
      </div>
      <SidebarResizeHandle />
    </Sidebar>
  )
}
