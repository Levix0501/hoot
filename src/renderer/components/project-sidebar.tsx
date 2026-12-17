import { FolderPlusIcon, ListTodoIcon, RepeatIcon, SettingsIcon, SquarePenIcon } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { isIssueOpen } from '../../shared/issues'
import { isSidebarTab, type SidebarTab } from '../../shared/sidebar-tabs'
import { sessionsSummary, sessionState } from '../lib/session-state'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import { isAllWorkPage, isRoutinesPage } from '../store/page-history'
import { ChatItem } from './chat-item'
import { ComputerGroups } from './computer-group'
import { IssuesPanel } from './issues/issues-panel'
import { useShownProjectId } from './issues/use-issue-projects'
import { NeedsYouGroup } from './needs-you-group'
import { NewChatItem } from './new-chat-item'
import { OpenIssueCount } from './open-issue-count'
import { ProjectItem } from './project-item'
import { ProjectRows } from './project-rows'
import { SidebarResizeHandle } from './sidebar-resize-handle'
import { StateLight } from './state-light'
import { UpdateButton } from './update-button'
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
  SidebarSeparator,
} from './ui/sidebar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'

/**
 * A project in the sidebar: its row, which is also its own folder's, with
 * the rows of its worktrees below it while it is expanded, or a line saying
 * it has no sessions.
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

/** The row above this computer's projects that adds a project, with the folder picked. */
function AddProjectItem() {
  const addProject = useAppStore((state) => state.addProject)
  return (
    <SidebarMenuItem>
      <SidebarMenuButton onClick={() => void addProject()} data-testid="add-project">
        <FolderPlusIcon />
        <span>Add Project</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/**
 * The Projects tab: the row that adds a project, then this computer's
 * projects, each with its rows, then a group for each other computer added.
 */
function ProjectsPanel() {
  const projects = useAppStore((state) => state.projects)
  return (
    <>
      <SidebarGroup>
        <SidebarMenu className="gap-px" data-testid="project-list">
          <AddProjectItem />
          {projects.map((project) => (
            <ProjectEntry key={project.root} project={project} />
          ))}
        </SidebarMenu>
      </SidebarGroup>
      <ComputerGroups />
    </>
  )
}

/** The Chats tab: every chat, newest first. */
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

/** How far each tab was scrolled when it, or the sidebar, last left the window. */
const scrollTops: Record<SidebarTab, number> = { projects: 0, chats: 0, issues: 0 }

/**
 * What a tab shows while it is chosen, which scrolls by itself and comes
 * back scrolled as it was, before the window paints it, when the tab is
 * chosen again or the sidebar comes back after the settings took its place.
 */
function TabList({
  tab,
  className,
  children,
}: {
  tab: SidebarTab
  className?: string
  children: ReactNode
}) {
  const listRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    list.scrollTop = scrollTops[tab]
    // Read before React takes the list out of the window.
    return () => {
      scrollTops[tab] = list.scrollTop
    }
  }, [tab])
  return (
    <SidebarContent ref={listRef} className={cn('h-full', className)}>
      {children}
    </SidebarContent>
  )
}

/** A tab's panel, which holds what the tab shows only while it is chosen. */
function TabPanel({
  tab,
  className,
  children,
}: {
  tab: SidebarTab
  className?: string
  children: ReactNode
}) {
  return (
    <TabsContent value={tab} className="min-h-0" data-testid={`sidebar-panel-${tab}`}>
      <TabList tab={tab} className={className}>
        {children}
      </TabList>
    </TabsContent>
  )
}

/**
 * What a tab shows after its name while its sessions run: the light of
 * their most pressing state, the chats' for Chats and the projects' for
 * Projects.
 */
function TabLight({ chats }: { chats: boolean }) {
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => (session.chatId !== null) === chats)
        .map((session) => sessionState(session)),
    ),
  )
  const summary = sessionsSummary(states)
  if (summary === null) return null
  return (
    <>
      <StateLight
        state={summary.state}
        testId={`sidebar-tab-${chats ? 'chats' : 'projects'}-light`}
      />
      <span className="sr-only">{summary.description}</span>
    </>
  )
}

/**
 * The sidebar's tabs, each of which takes the rest of its height: Projects,
 * Chats and Issues. The one chosen is kept for the next time Hoot opens.
 * Each shows after its name what needs to be seen there, whichever is
 * chosen: the light of its sessions, or the number of open issues.
 */
function SidebarTabs() {
  const tab = useAppStore((state) => state.sidebarTab)
  const setSidebarTab = useAppStore((state) => state.setSidebarTab)
  const openIssues = useAppStore((state) => state.issues.filter(isIssueOpen).length)
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        if (isSidebarTab(value)) setSidebarTab(value)
      }}
      className="min-h-0 flex-1 gap-0"
    >
      <div className="shrink-0 px-2 pt-2 pb-1">
        <TabsList className="w-full">
          <TabsTrigger value="projects" className="text-[13px]" data-testid="sidebar-tab-projects">
            Projects
            <TabLight chats={false} />
          </TabsTrigger>
          <TabsTrigger value="chats" className="text-[13px]" data-testid="sidebar-tab-chats">
            Chats
            <TabLight chats />
          </TabsTrigger>
          <TabsTrigger value="issues" className="text-[13px]" data-testid="sidebar-tab-issues">
            Issues
            <OpenIssueCount
              count={openIssues}
              className="text-muted-foreground"
              testId="sidebar-tab-issues-count"
            />
          </TabsTrigger>
        </TabsList>
      </div>
      <TabPanel tab="projects">
        <ProjectsPanel />
      </TabPanel>
      <TabPanel tab="chats">
        <ChatsPanel />
      </TabPanel>
      {/* A row the keyboard focus scrolls into view shows below the header over the rows. */}
      <TabPanel tab="issues" className="scroll-pt-7">
        <IssuesPanel />
      </TabPanel>
    </Tabs>
  )
}

/**
 * The sidebar's first row, above New chat: opens the All work page, where
 * needs are said and become issues.
 */
function AllWorkItem() {
  const showAllWork = useAppStore((state) => state.showAllWork)
  const selected = useAppStore((state) => isAllWorkPage(state.currentPage))
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={selected}
        onClick={() => showAllWork()}
        data-testid="sidebar-all-work"
      >
        <ListTodoIcon />
        <span>All work</span>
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
  const showSettings = useAppStore((state) => state.showSettings)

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
      <SidebarGroup className="shrink-0 pb-0">
        <SidebarMenu className="gap-px">
          <AllWorkItem />
          <NewChatItem />
          <NewIssueItem />
          <RoutinesItem />
        </SidebarMenu>
      </SidebarGroup>
      <SidebarTabs />
      {/* Between the tabs and the footer, from edge to edge, 1px also in a low window. */}
      <SidebarSeparator className="mx-0 shrink-0" />
      {/* Below the tabs, so that they stay where they are as it comes and goes. */}
      <NeedsYouGroup />
      <SidebarFooter>
        <SidebarMenu className="gap-px">
          {/*
            While a newer version of Hoot is out, its button stands at the
            right of Settings, as far from the row's right end as from its
            top and bottom.
          */}
          <SidebarMenuItem className="flex items-center gap-2">
            <SidebarMenuButton onClick={() => showSettings()} data-testid="sidebar-settings">
              <SettingsIcon />
              <span>Settings</span>
            </SidebarMenuButton>
            <UpdateButton className="mr-1.5" />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarResizeHandle />
    </Sidebar>
  )
}
