import {
  CircleDotIcon,
  FolderPlusIcon,
  PencilSparklesIcon,
  RepeatIcon,
  SettingsIcon,
} from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { SIDEBAR_ROWS_MIN_HEIGHT } from '../../shared/issues-group-height'
import { isRemotePath } from '../../shared/remote'
import { sessionsSummary, sessionState } from '../lib/session-state'
import { useAppStore } from '../store/app-store'
import { isRoutinesPage } from '../store/page-history'
import { ChatItem } from './chat-item'
import { ComputerGroups } from './computer-group'
import { IssuesGroup } from './issues/issues-group'
import { NewChatItem } from './new-chat-item'
import { contextMenuParts } from './menu-parts'
import { NewChatMenuEntries } from './new-session-menu-entries'
import { ProjectItem } from './project-item'
import { ProjectRows, SLIDING } from './project-rows'
import { GROUP_ACTION, GroupLabel, SummaryLight } from './sidebar-group-label'
import { SidebarResizeHandle } from './sidebar-resize-handle'
import { UpdateButton } from './update-button'
import { Collapsible, CollapsibleContent } from './ui/collapsible'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from './ui/sidebar'

/**
 * A project in the sidebar: its row, with its Local row and its worktrees
 * below it while it is expanded, or a line saying it has no sessions.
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
 * The sidebar's Issues row, above the projects: it shows the issue list, with
 * what is checked in its Project filter as it is, and is selected while the
 * list is shown. An issue's page selects the issue's row in the Issues group
 * instead.
 */
function IssuesItem() {
  const showIssueList = useAppStore((state) => state.showIssueList)
  const selected = useAppStore((state) => state.currentPage?.kind === 'issue-list')
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={selected}
        onClick={() => showIssueList()}
        data-testid="sidebar-issues"
      >
        <CircleDotIcon />
        <span className="min-w-0 flex-1 truncate">Issues</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** The sidebar's Routines row, below Issues: opens the repeatable routines page. */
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
        <span className="min-w-0 flex-1 truncate">Routines</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** How far the project list was scrolled when the sidebar last left the window. */
let listScrollTop = 0

/**
 * The sidebar's Projects group, below Issues and New chat: its title, which
 * expands and collapses it, and whose button adds a project; then each
 * project, with its rows below it.
 */
function ProjectsGroup() {
  const projects = useAppStore((state) => state.projects)
  const addProject = useAppStore((state) => state.addProject)
  const expanded = useAppStore((state) => !state.collapsedGroups.has('projects'))
  const setGroupExpanded = useAppStore((state) => state.setGroupExpanded)
  // The states of the projects' sessions, in their own folders and their
  // worktrees; another computer's group shows those of its projects.
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => session.chatId === null && !isRemotePath(session.projectRoot))
        .map((session) => sessionState(session)),
    ),
  )
  // Its rows show the projects themselves while it is expanded.
  const summary = expanded ? null : sessionsSummary(states)
  return (
    <Collapsible
      render={<SidebarGroup />}
      open={expanded}
      onOpenChange={(open) => setGroupExpanded('projects', open)}
      data-testid="projects-group"
    >
      <div className="group/title">
        <GroupLabel
          name="Projects"
          expanded={expanded}
          end={summary && <SummaryLight summary={summary} testId="projects" />}
          testId="projects"
        />
        <SidebarGroupAction
          className={GROUP_ACTION}
          onClick={() => void addProject()}
          data-testid="add-project"
        >
          <FolderPlusIcon />
          <span className="sr-only">Add Project</span>
        </SidebarGroupAction>
      </div>
      <CollapsibleContent className={SLIDING}>
        <SidebarGroupContent>
          {projects.length === 0 ? (
            <p className="px-2 py-1 text-sm text-muted-foreground" data-testid="no-projects">
              No projects
            </p>
          ) : (
            <SidebarMenu className="gap-px" data-testid="project-list">
              {projects.map((project) => (
                <ProjectEntry key={project.root} project={project} />
              ))}
            </SidebarMenu>
          )}
        </SidebarGroupContent>
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The sidebar's Chats group, below the projects: its title, which expands
 * and collapses it, and whose right-click menu starts a chat with the agent
 * chosen there, and whose button starts one with the default agent; then
 * each chat, newest first.
 */
function ChatsGroup() {
  const chats = useAppStore((state) => state.chats)
  const newChat = useAppStore((state) => state.newChat)
  const expanded = useAppStore((state) => !state.collapsedGroups.has('chats'))
  const setGroupExpanded = useAppStore((state) => state.setGroupExpanded)
  // The states of the open chats, the ones their rows show.
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => session.chatId !== null)
        .map((session) => sessionState(session)),
    ),
  )
  // Its rows show the chats themselves while it is expanded.
  const summary = expanded ? null : sessionsSummary(states)
  return (
    <Collapsible
      render={<SidebarGroup />}
      open={expanded}
      onOpenChange={(open) => setGroupExpanded('chats', open)}
      data-testid="chats-group"
    >
      <div className="group/title">
        <ContextMenu>
          <ContextMenuTrigger
            render={
              <GroupLabel
                name="Chats"
                expanded={expanded}
                end={summary && <SummaryLight summary={summary} testId="chats" />}
                testId="chats"
              />
            }
          />
          <ContextMenuContent className="w-auto min-w-48">
            <NewChatMenuEntries
              components={contextMenuParts}
              onSelect={(agentId, computerId) => void newChat(agentId, computerId)}
              testId="chats-agent"
            />
          </ContextMenuContent>
        </ContextMenu>
        <SidebarGroupAction
          className={GROUP_ACTION}
          aria-label="New chat"
          onClick={() => void newChat()}
          data-testid="new-chat-group-action"
        >
          <PencilSparklesIcon />
        </SidebarGroupAction>
      </div>
      <CollapsibleContent className={SLIDING}>
        <SidebarGroupContent>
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
        </SidebarGroupContent>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function ProjectSidebar() {
  const showSettings = useAppStore((state) => state.showSettings)

  // The sidebar leaves the window while the settings take its place; its
  // list comes back scrolled as it was, before the window paints it.
  const listRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    list.scrollTop = listScrollTop
    // Read before React takes the list out of the window.
    return () => {
      listScrollTop = list.scrollTop
    }
  }, [])

  return (
    // Slides out of the window when collapsed, and back in when expanded. In
    // each of its rows, the icon, the name and what follows are 6px apart.
    <Sidebar aria-label="Projects" className="**:data-[sidebar=menu-button]:gap-1.5">
      {/*
        The sidebar's part of the window's top row, which drags the window.
        The traffic lights and the navigation sit on it. It reaches over the
        sidebar's right border, so that the line drags the window too.
      */}
      <SidebarHeader className="-mr-px h-11.5 shrink-0 [app-region:drag]" />
      {/* No lower than its lowest as the Issues group below it is made higher. */}
      <SidebarContent ref={listRef} style={{ minHeight: SIDEBAR_ROWS_MIN_HEIGHT }}>
        <SidebarGroup className="pb-0">
          <SidebarMenu className="gap-px">
            <IssuesItem />
            <RoutinesItem />
            <NewChatItem />
          </SidebarMenu>
        </SidebarGroup>
        <ProjectsGroup />
        <ComputerGroups />
        <ChatsGroup />
      </SidebarContent>
      <IssuesGroup />
      {/* Between the Issues group and the footer, from edge to edge, 1px also in a low window. */}
      <SidebarSeparator className="mx-0 shrink-0" />
      <SidebarFooter>
        <SidebarMenu>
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
