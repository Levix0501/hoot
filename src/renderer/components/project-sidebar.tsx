import { ClockIcon, ListTodoIcon, SettingsIcon, SquarePenIcon } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Project } from '../../shared/ipc'
import { useMessages } from '../lib/messages'
import { scrollToRow } from '../lib/scroll-to-row'
import type { SidebarProject } from '../lib/sidebar-project'
import { currentSessionId, useAppStore } from '../store/app-store'
import { useTasksView } from '../store/tasks-view-store'
import { RemoteProjectPanel } from './computer-group'
import { NeedsYou } from './needs-you'
import { ProjectItem } from './project-item'
import { ProjectRows } from './project-rows'
import { SidebarResizeHandle } from './sidebar-resize-handle'
import { focusNewTask } from './tasks/new-task-form'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from './ui/sidebar'
import { UpdateButton } from './update-button'
import { useSidebarProject } from './use-sidebar-project'

/**
 * A project in the sidebar: its row, which is also its own folder's, with
 * the rows of its sessions and of its worktrees below it.
 */
function ProjectEntry({ project }: { project: Project }) {
  return (
    <li data-testid="project" data-project-root={project.root}>
      <ProjectItem project={project} />
      <ProjectRows project={project} />
    </li>
  )
}

/** The project chosen among the tabs, this computer's or another's, with its rows. */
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

/**
 * How far each project's rows were scrolled when they, or the sidebar, last
 * left the window, by the project's root.
 */
const scrollTops = new Map<string, number>()

/**
 * What the sidebar shows between its rows above and below, which scrolls by
 * itself and comes back scrolled as it was, before the window paints it,
 * when it is chosen again or the sidebar comes back after the settings took
 * its place. Each project has a list of its own (see `SidebarPanel`). The
 * session shown comes into view as it starts, as a new one's row is the last.
 */
function PanelList({ scrollKey, children }: { scrollKey: string; children: ReactNode }) {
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
  const starting = useAppStore((state) => {
    const id = currentSessionId(state)
    return state.sessions.some((session) => session.id === id && session.status === 'starting')
      ? id
      : null
  })
  useLayoutEffect(() => {
    const list = listRef.current
    const row = starting === null ? null : list?.querySelector(`[data-session-id="${starting}"]`)
    if (list && row) scrollToRow(list, row)
  }, [starting])
  return (
    <SidebarContent ref={listRef} className="min-h-0 flex-1" data-testid="sidebar-panel-projects">
      {children}
    </SidebarContent>
  )
}

/**
 * What the sidebar shows, taking the rest of its height: the project chosen
 * among the tabs, with its rows.
 */
function SidebarPanel() {
  const shown = useSidebarProject()
  const key = shown?.root ?? ''
  return (
    <PanelList key={key} scrollKey={key}>
      <ProjectPanel shown={shown} />
    </PanelList>
  )
}

/**
 * What the main area shows of a project's tasks: the form a new one is
 * written in, or one of them, each beside their list; `null` for neither.
 */
function useTasksShown(): 'form' | 'task' | null {
  const root = useAppStore(({ currentPage }) =>
    currentPage?.kind === 'tasks' ? currentPage.folder.projectRoot : null,
  )
  const writing = useTasksView(({ shown }) => root !== null && shown[root] === 'new')
  return root === null ? null : writing ? 'form' : 'task'
}

/**
 * The sidebar's first row: opens the form a new task is written in, in the
 * tab of the project's tasks, with the keyboard in it, also where it shows
 * already. Another computer's projects have none here.
 */
function NewTaskItem() {
  const t = useMessages()
  const shown = useSidebarProject()
  const showNewTask = useAppStore((state) => state.showNewTask)
  const selected = useTasksShown() === 'form'
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={selected}
        disabled={shown?.kind !== 'local'}
        onClick={() => {
          showNewTask()
          focusNewTask()
        }}
        data-testid="sidebar-new-task"
      >
        <SquarePenIcon />
        <span>{t.tasks.newTask}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/**
 * The sidebar's Tasks row, below New task: opens the tab of the project's
 * tasks, with the one shown there last. Another computer's are not known here.
 */
function TasksItem() {
  const t = useMessages()
  const shown = useSidebarProject()
  const showTasks = useAppStore((state) => state.showTasks)
  const selected = useTasksShown() === 'task'
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={selected}
        disabled={shown?.kind !== 'local'}
        onClick={() => showTasks()}
        data-testid="sidebar-tasks"
      >
        <ListTodoIcon />
        <span>{t.sidebar.tasks}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** The sidebar's Scheduled row, below Tasks: opens the tab of the project's scheduled tasks. */
function ScheduledItem() {
  const t = useMessages()
  const shown = useSidebarProject()
  const showScheduled = useAppStore((state) => state.showScheduled)
  const selected = useAppStore((state) => state.currentPage?.kind === 'scheduled')
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={selected}
        disabled={shown === null}
        onClick={() => showScheduled()}
        data-testid="sidebar-scheduled"
      >
        <ClockIcon />
        <span>{t.sidebar.scheduled}</span>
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
    // Below the window's top row. Slides out of the window when collapsed, and
    // back in when expanded. In each of its rows, the icon, the name and what
    // follows are 6px apart. The line at its right is the main area's (see
    // `App`).
    <Sidebar
      aria-label={t.sidebar.label}
      className="top-10 h-auto group-data-[side=left]:border-r-0 **:data-[sidebar=menu-button]:gap-1.5"
    >
      <SidebarGroup className="shrink-0">
        <SidebarMenu className="gap-px">
          <NewTaskItem />
          <TasksItem />
          <ScheduledItem />
        </SidebarMenu>
      </SidebarGroup>
      <SidebarPanel />
      <NeedsYou />
      <SidebarFooter>
        <SidebarMenu className="gap-px">
          <SettingsItem />
        </SidebarMenu>
      </SidebarFooter>
      <SidebarResizeHandle />
    </Sidebar>
  )
}
