import { ListTodoIcon, RepeatIcon, SettingsIcon } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Project } from '../../shared/ipc'
import { useMessages } from '../lib/messages'
import type { SidebarProject } from '../lib/sidebar-project'
import { useAppStore } from '../store/app-store'
import { isRoutinesPage, isTasksPage } from '../store/page-history'
import { RemoteProjectPanel } from './computer-group'
import { ProjectItem } from './project-item'
import { ProjectRows } from './project-rows'
import { SidebarResizeHandle } from './sidebar-resize-handle'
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
 * its place. Each project has a list of its own (see `SidebarPanel`).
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
 * The sidebar's first row: opens the Tasks page, where needs are said and
 * become issues.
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

/** The sidebar's Routines row, below Tasks: opens the repeatable routines page. */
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
      className="group-data-[side=left]:border-r-0 *:data-[slot=sidebar-inner]:bg-tab-bar **:data-[sidebar=menu-button]:gap-1.5"
    >
      {/*
        The sidebar's part of the window's top row, as high as the projects'
        tabs and in their color, which drags the window. The traffic lights
        and the navigation sit on it.
      */}
      <SidebarHeader className="h-10 shrink-0 [app-region:drag]" />
      <div className="flex min-h-0 flex-1 flex-col rounded-tl-[8px] bg-sidebar">
        <SidebarGroup className="shrink-0">
          <SidebarMenu className="gap-px">
            <TasksItem />
            <RoutinesItem />
          </SidebarMenu>
        </SidebarGroup>
        <SidebarPanel />
        <SidebarFooter>
          <SidebarMenu className="gap-px">
            <SettingsItem />
          </SidebarMenu>
        </SidebarFooter>
      </div>
      <SidebarResizeHandle />
    </Sidebar>
  )
}
