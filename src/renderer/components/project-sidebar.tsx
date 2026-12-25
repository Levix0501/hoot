import { ListTodoIcon, MessageSquareIcon, RepeatIcon, SettingsIcon } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { useMessages } from '../lib/messages'
import { sessionsSummary, sessionState } from '../lib/session-state'
import type { SidebarProject } from '../lib/sidebar-project'
import { useAppStore } from '../store/app-store'
import { isRoutinesPage, isTasksPage } from '../store/page-history'
import { ChatItem } from './chat-item'
import { RemoteProjectPanel } from './computer-group'
import { NewChatItem } from './new-chat-item'
import { ProjectItem } from './project-item'
import { ProjectRows } from './project-rows'
import { SidebarResizeHandle } from './sidebar-resize-handle'
import { StateLight } from './state-light'
import { Collapsible } from './ui/collapsible'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from './ui/sidebar'
import { UpdateButton } from './update-button'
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
 * What the sidebar shows while a project is chosen among the tabs: the
 * project, this computer's or another's, with its rows.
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

/** What the sidebar shows while Chats is chosen: every chat, newest first. */
function ChatsPanel() {
  const t = useMessages()
  const chats = useAppStore((state) => state.chats)
  return (
    <SidebarGroup>
      {chats.length === 0 ? (
        <p className="px-2 py-1 text-sm text-muted-foreground" data-testid="no-chats">
          {t.sidebar.noChats}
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
 * sidebar, last left the window: each project's, by its root, and Chats'.
 */
const scrollTops = new Map<string, number>()

/**
 * What the sidebar shows between its rows above and below, which scrolls by
 * itself and comes back scrolled as it was, before the window paints it,
 * when it is chosen again or the sidebar comes back after the settings took
 * its place. Each of them has a list of its own (see `SidebarPanel`).
 */
function PanelList({
  scrollKey,
  testId,
  children,
}: {
  scrollKey: string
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
    <SidebarContent ref={listRef} className="min-h-0 flex-1" data-testid={testId}>
      {children}
    </SidebarContent>
  )
}

/**
 * What the sidebar shows, taking the rest of its height: the project chosen
 * among the tabs, with its rows, or the chats.
 */
function SidebarPanel() {
  const tab = useAppStore((state) => state.sidebarTab)
  const shown = useSidebarProject()
  const key = tab === 'projects' ? `project:${shown?.root ?? ''}` : tab
  return (
    <PanelList key={key} scrollKey={key} testId={`sidebar-panel-${tab}`}>
      {tab === 'projects' ? <ProjectPanel shown={shown} /> : <ChatsPanel />}
    </PanelList>
  )
}

/**
 * The sidebar's first row, above New chat: opens the Tasks page, where
 * needs are said and become issues.
 */
function TasksItem() {
  const t = useMessages()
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
        <span>{t.sidebar.tasks}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** The sidebar's Routines row, below New chat: opens the repeatable routines page. */
function RoutinesItem() {
  const t = useMessages()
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
        <span>{t.sidebar.routines}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/**
 * The sidebar's Chats row, above Settings: shows the chats in the sidebar.
 * While chats run, the light of their most pressing state is at its end.
 */
function ChatsItem() {
  const t = useMessages()
  const chosen = useAppStore((state) => state.sidebarTab === 'chats')
  const setSidebarTab = useAppStore((state) => state.setSidebarTab)
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => session.chatId !== null)
        .map((session) => sessionState(session)),
    ),
  )
  const summary = sessionsSummary(states)
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={chosen}
        onClick={() => setSidebarTab('chats')}
        data-testid="sidebar-tab-chats"
      >
        <MessageSquareIcon />
        <span className="flex-1">{t.sidebar.chats}</span>
        {summary && (
          <>
            <StateLight state={summary.state} testId="sidebar-tab-chats-light" />
            <span className="sr-only">{summary.description}</span>
          </>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/**
 * The sidebar's Settings row, its last: opens the settings, which take the
 * place of the sidebar, the main area and the navigation. While a newer
 * version of Hoot is out, the update button is at its right, as far from the
 * row's right end as from its top and bottom.
 */
function SettingsItem() {
  const t = useMessages()
  const showSettings = useAppStore((state) => state.showSettings)
  return (
    <SidebarMenuItem className="flex items-center gap-1 pr-px">
      <SidebarMenuButton onClick={() => showSettings()} data-testid="sidebar-settings">
        <SettingsIcon />
        <span>{t.sidebar.settings}</span>
      </SidebarMenuButton>
      <UpdateButton />
    </SidebarMenuItem>
  )
}

export function ProjectSidebar() {
  const t = useMessages()
  return (
    // Slides out of the window when collapsed, and back in when expanded. In
    // each of its rows, the icon, the name and what follows are 6px apart. The
    // line at its right is the main area's (see `App`).
    <Sidebar
      aria-label={t.sidebar.label}
      className="group-data-[side=left]:border-r-0 **:data-[sidebar=menu-button]:gap-1.5"
    >
      {/*
        The sidebar's part of the window's top row, as high as the projects'
        tabs, which drags the window. The traffic lights and the navigation
        sit on it.
      */}
      <SidebarHeader className="h-[41px] shrink-0 [app-region:drag]" />
      <SidebarGroup className="shrink-0">
        <SidebarMenu className="gap-px">
          <TasksItem />
          <NewChatItem />
          <RoutinesItem />
        </SidebarMenu>
      </SidebarGroup>
      <SidebarPanel />
      <SidebarFooter>
        <SidebarMenu className="gap-px">
          <ChatsItem />
          <SettingsItem />
        </SidebarMenu>
      </SidebarFooter>
      <SidebarResizeHandle />
    </Sidebar>
  )
}
