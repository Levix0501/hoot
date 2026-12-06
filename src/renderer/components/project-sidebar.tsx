import {
  ChevronRightIcon,
  CircleDotIcon,
  FolderPlusIcon,
  PencilSparklesIcon,
  RepeatIcon,
  SettingsIcon,
} from 'lucide-react'
import { Fragment, useLayoutEffect, useMemo, useRef, type ComponentProps } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { isIssueOpen } from '../../shared/issues'
import { sessionsSummary, sessionState, type SessionsSummary } from '../lib/session-state'
import { cn } from '../lib/utils'
import { hasLocalSessions, sessionWorktrees, useAppStore } from '../store/app-store'
import { isIssuesPage, isRoutinesPage } from '../store/page-history'
import { worktreeRows, type WorktreeRow } from '../store/worktree-rows'
import { OpenIssueCount } from './open-issue-count'
import { ChatAgentMenuEntries } from './chat-agent-menu'
import { ChatItem } from './chat-item'
import { LocalItem } from './local-item'
import { NewChatItem } from './new-chat-item'
import { contextComponents, ProjectItem } from './project-item'
import { SavedSessionItem } from './saved-session-item'
import { SessionItem } from './session-item'
import { SidebarResizeHandle } from './sidebar-resize-handle'
import { StateLight } from './state-light'
import { UpdateButton } from './update-button'
import { UsageButton } from './usage-button'
import { WorktreeItem } from './worktree-item'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from './ui/sidebar'

/**
 * What slides open and closed below a row or a group's title, as the sidebar
 * itself slides, or shows and hides at once when the system reduces motion.
 * What reaches more than 2px past it is cut off, so that the focus ring of a
 * row, 2px wide, shows whole, also at its top and bottom. (Chromium keeps
 * such a margin only when the sides are cut off too.)
 */
const SLIDING =
  'h-(--collapsible-panel-height) min-w-0 overflow-clip transition-[height] duration-200 ease-linear [overflow-clip-margin:2px] data-ending-style:h-0 data-starting-style:h-0 motion-reduce:duration-0'

/**
 * The rows below a project's or a worktree's row, which slide open and
 * closed. Like Issues and New chat, they are 1px apart, and 1px below that
 * row.
 */
const SLIDING_ROWS = `${SLIDING} flex flex-col gap-px [&>:first-child]:mt-px`

/**
 * A group's action, which shows only while the pointer is on the group's
 * title row or the keyboard focus is in it, with an icon as large as the
 * title's chevron rather than a row's. The row marks itself `group/title`.
 */
const GROUP_ACTION =
  'opacity-0 group-hover/title:opacity-100 group-has-focus-visible/title:opacity-100 [&>svg]:size-3.5'

/**
 * The title of one of the sidebar's groups, which expands and collapses the
 * group: its name, then a chevron, which points down while the group is
 * expanded and at the name while it is collapsed, and shows while the group
 * is collapsed, or while the pointer is on the title's row or the keyboard
 * focus is in it; then, while the group is collapsed and has sessions, at
 * the row's right end, the light of their most pressing state, as a
 * worktree's row shows it, hidden while the group's action shows in its
 * place. The title's row, around it and the action, marks itself
 * `group/title`.
 */
function GroupLabel({
  name,
  expanded,
  summary,
  testId,
  className,
  ...props
}: ComponentProps<'div'> & {
  name: string
  expanded: boolean
  summary: SessionsSummary | null
  testId: string
}) {
  return (
    <SidebarGroupLabel
      render={<CollapsibleTrigger />}
      className={cn('w-full cursor-default gap-1.5', className)}
      data-testid={`${testId}-label`}
      {...props}
    >
      {name}
      {/*
        It turns as the group slides. Its box turns rather than the icon
        itself, which Chromium would turn without the GPU.
      */}
      <span
        className={cn(
          'flex shrink-0 transition-[rotate] duration-200 ease-linear motion-reduce:duration-0',
          expanded &&
            'rotate-90 opacity-0 group-hover/title:opacity-100 group-has-focus-visible/title:opacity-100',
        )}
        data-testid={`${testId}-chevron`}
      >
        <ChevronRightIcon className="size-3.5" />
      </span>
      {summary && (
        <>
          <StateLight
            state={summary.state}
            className="ml-auto group-hover/title:hidden group-has-focus-visible/title:hidden"
            testId={`${testId}-light`}
          />
          <span className="sr-only">{summary.description}</span>
        </>
      )}
    </SidebarGroupLabel>
  )
}

/**
 * The line saying a project, a worktree or a Local row has no sessions, in
 * the place of their rows, as small as a session's name. It keeps its height
 * while the list is measured closed, before it slides open: shrunk to its
 * text there, the list would slide open short and then jump.
 */
function NoSessions({ className, testId }: { className: string; testId: string }) {
  return (
    <li
      className={cn('flex h-7.5 shrink-0 items-center text-xs text-muted-foreground', className)}
      data-testid={testId}
    >
      No sessions
    </li>
  )
}

/**
 * A worktree's sessions, below its row, or with a `path` of `null`, those in
 * the project's own folder, below its Local row; in the order they were
 * made: the saved sessions, and the sessions started there that Hoot does not
 * keep, such as those of an issue; or a line saying there are none.
 */
function WorktreeSessions({ projectRoot, path }: { projectRoot: string; path: string | null }) {
  const sessions = useAppStore(
    useShallow((state) =>
      state.sessions.filter(
        (session) =>
          session.chatId === null &&
          session.projectRoot === projectRoot &&
          session.worktreePath === path,
      ),
    ),
  )
  const savedSessions = useAppStore(
    useShallow((state) =>
      state.savedSessions.filter(
        (saved) => saved.projectRoot === projectRoot && saved.worktreePath === path,
      ),
    ),
  )
  const rows = [
    ...savedSessions.map((saved) => ({
      at: saved.createdAt,
      key: `saved-${saved.id}`,
      row: <SavedSessionItem saved={saved} />,
    })),
    ...sessions
      .filter((session) => session.savedSessionId === null)
      .map((session) => ({
        at: session.createdAt,
        key: session.id,
        row: <SessionItem session={session} />,
      })),
  ].toSorted((a, b) => a.at - b.at)
  if (rows.length === 0) {
    // Where its sessions' icons would be.
    return <NoSessions className="pl-8" testId="no-worktree-sessions" />
  }
  return rows.map((entry) => <Fragment key={entry.key}>{entry.row}</Fragment>)
}

/**
 * A worktree in the sidebar: its row, with the rows of its sessions below it
 * while it is expanded, or a line saying it has none.
 */
function WorktreeEntry({ project, worktree }: { project: Project; worktree: WorktreeRow }) {
  const expanded = useAppStore((state) => !state.collapsedWorktrees.has(worktree.path))
  const setWorktreeExpanded = useAppStore((state) => state.setWorktreeExpanded)
  return (
    <Collapsible
      render={<li />}
      open={expanded}
      onOpenChange={(open) => setWorktreeExpanded(project.root, worktree.path, open)}
      data-testid="worktree"
      data-worktree-path={worktree.path}
    >
      <WorktreeItem projectRoot={project.root} worktree={worktree} expanded={expanded} />
      <CollapsibleContent render={<ul />} className={SLIDING_ROWS} data-testid="worktree-rows">
        <WorktreeSessions projectRoot={project.root} path={worktree.path} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * A project's Local row, for the sessions in its own folder, with their rows
 * below it while it is expanded; only while it has such sessions.
 */
function LocalEntry({ project }: { project: Project }) {
  const shown = useAppStore((state) => hasLocalSessions(state, project.root))
  const expanded = useAppStore((state) => !state.collapsedLocal.has(project.root))
  const setLocalExpanded = useAppStore((state) => state.setLocalExpanded)
  if (!shown) return null
  return (
    <Collapsible
      render={<li />}
      open={expanded}
      onOpenChange={(open) => setLocalExpanded(project.root, open)}
      data-testid="local"
      data-project-root={project.root}
    >
      <LocalItem project={project} expanded={expanded} />
      <CollapsibleContent render={<ul />} className={SLIDING_ROWS} data-testid="local-rows">
        <WorktreeSessions projectRoot={project.root} path={null} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * A project's worktrees, after its Local row, newest first by when they were
 * made; each with its sessions below it.
 */
function ProjectWorktrees({ project }: { project: Project }) {
  const listed = useAppStore((state) => state.worktrees[project.root])
  const known = useAppStore((state) => state.knownWorktrees)
  const withSessions = useAppStore(
    useShallow((state) => sessionWorktrees(state.sessions, project.root)),
  )
  const rows = useMemo(
    () => worktreeRows(listed, withSessions, known),
    [listed, withSessions, known],
  )
  return rows.map((worktree) => (
    <WorktreeEntry key={worktree.path} project={project} worktree={worktree} />
  ))
}

/**
 * A project in the sidebar: its row, with its Local row and its worktrees
 * below it while it is expanded, or a line saying it has no sessions.
 */
function ProjectEntry({ project }: { project: Project }) {
  const expanded = useAppStore((state) => !state.collapsedProjects.has(project.id))
  const setProjectExpanded = useAppStore((state) => state.setProjectExpanded)
  // Whether nothing is listed below its row: known once its worktrees have been read.
  // Saved sessions of a worktree show only below the worktree's row.
  const empty = useAppStore(
    (state) =>
      state.worktrees[project.root]?.length === 0 &&
      !state.sessions.some((session) => session.projectRoot === project.root) &&
      !hasLocalSessions(state, project.root),
  )
  return (
    <Collapsible
      render={<li />}
      open={expanded}
      onOpenChange={(open) => setProjectExpanded(project.id, open)}
      data-testid="project"
      data-project-root={project.root}
    >
      <ProjectItem project={project} expanded={expanded} />
      <CollapsibleContent render={<ul />} className={SLIDING_ROWS} data-testid="project-rows">
        {empty ? (
          // Where its worktrees' icons would be.
          <NoSessions className="pl-5" testId="no-sessions" />
        ) : (
          <>
            <LocalEntry project={project} />
            <ProjectWorktrees project={project} />
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The sidebar's Issues row, above the projects: it shows the issue list, with
 * what is checked in its Project filter as it is, and how many of the issues
 * the window shows are open. It is selected while an Issues page is shown.
 */
function IssuesItem() {
  const showIssueList = useAppStore((state) => state.showIssueList)
  const openIssues = useAppStore((state) => state.issues.filter(isIssueOpen).length)
  const selected = useAppStore((state) => isIssuesPage(state.currentPage))
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={selected}
        onClick={() => showIssueList()}
        data-testid="sidebar-issues"
      >
        <CircleDotIcon />
        <span className="min-w-0 flex-1 truncate">Issues</span>
        <OpenIssueCount count={openIssues} testId="sidebar-open-issues" />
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
  // The states of the projects' sessions, in their own folders and their worktrees.
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => session.chatId === null)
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
        <GroupLabel name="Projects" expanded={expanded} summary={summary} testId="projects" />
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
              <GroupLabel name="Chats" expanded={expanded} summary={summary} testId="chats" />
            }
          />
          <ContextMenuContent className="w-auto min-w-48">
            <ChatAgentMenuEntries
              components={contextComponents}
              onSelect={(agentId) => void newChat(agentId)}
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
      <SidebarContent ref={listRef}>
        <SidebarGroup className="pb-0">
          <SidebarMenu className="gap-px">
            <IssuesItem />
            <RoutinesItem />
            <NewChatItem />
          </SidebarMenu>
        </SidebarGroup>
        <ProjectsGroup />
        <ChatsGroup />
      </SidebarContent>
      {/* Between the list, which scrolls, and the footer, from edge to edge. */}
      <SidebarSeparator className="mx-0" />
      <SidebarFooter>
        <SidebarMenu>
          {/*
            At the right of Settings, the memory Hoot and its sessions hold;
            past it, while a newer version of Hoot is out, its button, as far
            from the row's right end as from its top and bottom.
          */}
          <SidebarMenuItem className="flex items-center gap-2">
            <SidebarMenuButton onClick={() => showSettings()} data-testid="sidebar-settings">
              <SettingsIcon />
              <span>Settings</span>
            </SidebarMenuButton>
            <UsageButton className="last:mr-1" />
            <UpdateButton className="mr-1.5" />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarResizeHandle />
    </Sidebar>
  )
}
