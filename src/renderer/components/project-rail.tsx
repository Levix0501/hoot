import {
  AutoScrollActivator,
  closestCenter,
  DndContext,
  DragOverlay,
  useSensor,
  useSensors,
  type Active,
  type DragEndEvent,
  type Modifier,
  type Over,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowDownIcon,
  MessageSquareIcon,
  PlusIcon,
  RotateCwIcon,
  SettingsIcon,
} from 'lucide-react'
import { useRef, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { remotePath, type RemoteComputer } from '../../shared/remote'
import { PROJECT_RAIL_WIDTH } from '../../shared/sidebar-width'
import { dragAccessibility } from '../lib/drag-accessibility'
import { DragSensor } from '../lib/drag-sensor'
import { useMessages } from '../lib/messages'
import { projectHue } from '../lib/project-badge'
import { sessionsSummary, sessionState, type SessionsSummary } from '../lib/session-state'
import { formatModShortcut } from '../lib/shortcuts'
import { cn } from '../lib/utils'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { ComputerMenuEntries, computerConnectionText } from './computer-group'
import { contextMenuParts, dropdownMenuParts } from './menu-parts'
import { ProjectBadge } from './project-badge'
import { StateLight } from './state-light'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Kbd } from './ui/kbd'
import { Spinner } from './ui/spinner'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip'
import { useComputers, useSidebarProject } from './use-sidebar-project'

/**
 * The class of a button in the column: 36px wide with rounded corners, its
 * icon lighter than the text until it is chosen.
 */
const BUTTON =
  'relative grid w-9 shrink-0 cursor-default place-items-center rounded-[11px] text-sidebar-foreground/70 outline-hidden hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring'

/**
 * The class of the button chosen: darker, with a bar at the column's left
 * edge, across its middle.
 */
const CHOSEN =
  'bg-sidebar-foreground/9 text-sidebar-foreground before:absolute before:top-[9px] before:bottom-[9px] before:-left-2 before:w-[3px] before:rounded-r-[3px] before:bg-sidebar-foreground hover:bg-sidebar-foreground/9 dark:bg-sidebar-foreground/12 dark:hover:bg-sidebar-foreground/12'

/**
 * How far to the right of a button in the column its tooltip is: as far as
 * starts every tooltip 4px past the column's border, the buttons being
 * centered in the column whatever their width.
 */
function tooltipOffset({ anchor }: { anchor: { width: number } }): number {
  return PROJECT_RAIL_WIDTH / 2 + 4 - anchor.width / 2
}

/**
 * `trigger`, a button in the column, with a tooltip to its right that gives
 * `label`, the name of what it shows or does, and its shortcut, if it has one;
 * none while `hidden`.
 */
function RailTooltip({
  label,
  shortcut,
  hidden = false,
  children: trigger,
}: {
  label: ReactNode
  shortcut?: string
  hidden?: boolean
  children: ReactElement
}) {
  return (
    <Tooltip disabled={hidden}>
      <TooltipTrigger render={trigger} />
      <TooltipContent side="right" sideOffset={tooltipOffset} data-testid="rail-tooltip">
        {label}
        {shortcut !== undefined && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * A light at the corner of a button in the column, on a circle of the
 * sidebar's color that sets it off from what it stands on.
 */
function CornerLight({
  summary,
  className,
  testId,
}: {
  summary: SessionsSummary
  className: string
  testId: string
}) {
  return (
    <>
      <span
        className={cn('absolute grid size-4 place-items-center rounded-full bg-sidebar', className)}
      >
        <StateLight state={summary.state} testId={testId} />
      </span>
      <span className="sr-only">{summary.description}</span>
    </>
  )
}

/** A project, as its button in the column shows it. */
interface RailProjectProps {
  root: string
  name: string
  hue: number
  chosen: boolean
  faded?: boolean
}

/**
 * What a project's button in the column shows: its badge, the first
 * characters of its name on a color of its own, ringed while it is shown and
 * faded while its computer is not connected; at the badge's corner, while
 * sessions are open in it, the light of their most pressing state.
 */
function RailProjectFace({ root, name, hue, chosen, faded = false }: RailProjectProps) {
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => session.chatId === null && session.projectRoot === root)
        .map((session) => sessionState(session)),
    ),
  )
  const summary = sessionsSummary(states)
  return (
    <>
      <ProjectBadge
        name={name}
        hue={hue}
        className={cn(
          chosen &&
            'shadow-[0_0_0_2px_var(--sidebar),0_0_0_3.5px_oklch(0.6_0.1_var(--hue))] dark:shadow-[0_0_0_2px_var(--sidebar),0_0_0_3.5px_oklch(0.75_0.09_var(--hue))]',
          faded && 'opacity-50',
        )}
        testId="rail-project-badge"
      />
      <span className="sr-only">{name}</span>
      {summary && (
        <CornerLight summary={summary} className="-right-1 -bottom-1" testId="rail-project-light" />
      )}
    </>
  )
}

/**
 * A project's button in the column, which shows it beside the column; its
 * name in its tooltip.
 */
function RailProject({
  root,
  name,
  hue,
  chosen,
  faded,
  className,
  ...props
}: RailProjectProps & ComponentProps<'button'>) {
  const showSidebarProject = useAppStore((state) => state.showSidebarProject)
  return (
    <RailTooltip label={name}>
      <button
        {...props}
        type="button"
        className={cn(BUTTON, 'h-9', chosen && CHOSEN, className)}
        // Pressing it leaves the keyboard focus where it is, as in a terminal.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => showSidebarProject(root)}
        aria-current={chosen || undefined}
        data-testid="rail-project"
        data-project-root={root}
        data-chosen={chosen}
      >
        <RailProjectFace root={root} name={name} hue={hue} chosen={chosen} faded={faded} />
      </button>
    </RailTooltip>
  )
}

/**
 * The button of a project of this computer's, which drags to another place
 * (see `RailProjects`). While it is dragged, the one following the pointer
 * stands for it.
 */
function SortableRailProject(props: RailProjectProps) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: props.root,
  })
  return (
    <RailProject
      {...props}
      {...listeners}
      ref={setNodeRef}
      className={cn(isDragging && 'opacity-0')}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    />
  )
}

/**
 * The copy of a project's button that follows the pointer while the project
 * is dragged: shaded as the button is under the pointer, and on the
 * sidebar's color, so that it hides what it passes over.
 */
function DraggedRailProject(props: RailProjectProps) {
  return (
    <div className="rounded-[11px] bg-sidebar" data-testid="rail-project-dragged">
      <div className={cn(BUTTON, 'h-9 cursor-grabbing bg-sidebar-accent', props.chosen && CHOSEN)}>
        <RailProjectFace {...props} />
      </div>
    </div>
  )
}

/**
 * This computer's projects in the column, each of which drags to another
 * place among them, the others making room. The dragged project follows the
 * pointer along the column, no further than they reach, and scrolls the
 * column near its ends; while it is dragged, the pointer shows a grab
 * wherever it is, and no part of the window drags the window.
 */
function RailProjects({ chosenRoot }: { chosenRoot: string | null }) {
  const t = useMessages()
  const projects = useAppStore((state) => state.projects)
  const moveProject = useAppStore((state) => state.moveProject)
  const listRef = useRef<HTMLDivElement>(null)
  const [draggedRoot, setDraggedRoot] = useState<string | null>(null)
  // A press that moves the pointer less than 6px is a click.
  const sensors = useSensors(useSensor(DragSensor, { activationConstraint: { distance: 6 } }))
  const projectName = ({ id }: Active | Over) =>
    projects.find((project) => project.root === String(id))?.name

  if (projects.length === 0) return null
  const dragged = projects.find((project) => project.root === draggedRoot)
  const propsOf = (project: Project): RailProjectProps => ({
    root: project.root,
    name: project.name,
    hue: projectHue(project.id),
    chosen: project.root === chosenRoot,
  })

  // Up and down only, among these projects and in sight.
  const keepAmongProjects: Modifier = ({
    transform,
    draggingNodeRect,
    scrollableAncestorRects: [column],
  }) => {
    const list = listRef.current?.getBoundingClientRect()
    if (draggingNodeRect === null || column === undefined || list === undefined) {
      return { ...transform, x: 0 }
    }
    const highest = Math.max(list.top, column.top) - draggingNodeRect.top
    const lowest = Math.min(list.bottom, column.bottom) - draggingNodeRect.bottom
    return { ...transform, x: 0, y: Math.max(highest, Math.min(lowest, transform.y)) }
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDraggedRoot(null)
    if (over !== null) moveProject(String(active.id), String(over.id))
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[keepAmongProjects]}
      accessibility={dragAccessibility(t, projectName)}
      // By where the dragged project is, as the pointer can be far from it, and
      // slowly enough to stop at a place among many.
      autoScroll={{ activator: AutoScrollActivator.DraggableRect, acceleration: 3 }}
      onDragStart={({ active }) => setDraggedRoot(String(active.id))}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDraggedRoot(null)}
    >
      <SortableContext
        items={projects.map((project) => project.root)}
        strategy={verticalListSortingStrategy}
      >
        <div ref={listRef} className="flex shrink-0 flex-col items-center gap-2">
          {projects.map((project) => (
            <SortableRailProject key={project.root} {...propsOf(project)} />
          ))}
        </div>
      </SortableContext>
      {createPortal(
        <>
          {draggedRoot !== null && (
            <div className="fixed inset-0 z-[998] cursor-grabbing [app-region:no-drag]" />
          )}
          <DragOverlay zIndex={999}>
            {dragged && <DraggedRailProject {...propsOf(dragged)} />}
          </DragOverlay>
        </>,
        document.body,
      )}
    </DndContext>
  )
}

/**
 * Another computer's part of the column: a short line, then its name, in
 * full in its tooltip with how the computer is connected while it is not,
 * whose menu, also a right click away, reconnects or removes the computer,
 * and hides the tooltip while it is open; then its projects' buttons, as it
 * listed them last, faded while it is not connected.
 */
function RailComputer({
  computer,
  chosenRoot,
}: {
  computer: RemoteComputer
  chosenRoot: string | null
}) {
  const connection = computerConnectionText(computer)
  const [menuOpen, setMenuOpen] = useState(false)
  const [contextMenuOpen, setContextMenuOpen] = useState(false)
  return (
    <>
      <span aria-hidden className="h-px w-5.5 shrink-0 bg-sidebar-border" />
      <ContextMenu onOpenChange={(open) => setContextMenuOpen(open)}>
        <ContextMenuTrigger render={<div className="flex w-12 shrink-0 justify-center" />}>
          <DropdownMenu onOpenChange={(open) => setMenuOpen(open)}>
            <RailTooltip
              hidden={menuOpen || contextMenuOpen}
              label={
                <>
                  {computer.name}
                  {connection !== null && (
                    <span className="text-muted-foreground">{connection}</span>
                  )}
                </>
              }
            >
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    className="max-w-12 cursor-default truncate rounded-sm px-0.5 text-[10px] leading-3.5 text-muted-foreground outline-hidden hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                    data-testid="rail-computer"
                    data-computer-id={computer.id}
                  />
                }
              >
                {computer.name}
                {connection !== null && <span className="sr-only">{connection}</span>}
              </DropdownMenuTrigger>
            </RailTooltip>
            <DropdownMenuContent
              align="start"
              className="w-auto min-w-48"
              finalFocus={focusAfterOverlay}
            >
              <ComputerMenuEntries components={dropdownMenuParts} computer={computer} />
            </DropdownMenuContent>
          </DropdownMenu>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
          <ComputerMenuEntries components={contextMenuParts} computer={computer} />
        </ContextMenuContent>
      </ContextMenu>
      {computer.projects.map((project) => {
        const root = remotePath(computer.id, project.root)
        return (
          <RailProject
            key={root}
            root={root}
            name={project.name}
            hue={projectHue(root)}
            chosen={root === chosenRoot}
            faded={computer.connection !== 'connected'}
          />
        )
      })}
    </>
  )
}

/**
 * The update button's circle: Hoot's blue, faint behind an icon of the same
 * blue, which is darker on the light sidebar and lighter on the dark one.
 */
const UPDATE_CIRCLE =
  'bg-chart-1/14 text-[oklch(0.56_0.19_259)] dark:bg-chart-1/24 dark:text-[oklch(0.76_0.13_259)]'

/**
 * The radius of the ring along the update button's circle, which is 28
 * wide, in a line 2 wide; and the ring's length.
 */
const DOWNLOAD_RING_RADIUS = 13
const DOWNLOAD_RING_LENGTH = 2 * Math.PI * DOWNLOAD_RING_RADIUS

/**
 * How much of the update has downloaded: an arc along the edge of the
 * update button's circle, clockwise from the top, which grows smoothly from
 * one percentage to the next; a dot to begin with, so that the download
 * shows as started.
 */
function DownloadRing({ percent }: { percent: number }) {
  const share = Math.max(2, Math.min(100, percent)) / 100
  return (
    <svg viewBox="0 0 28 28" className="absolute inset-0 size-full -rotate-90" aria-hidden>
      <circle
        cx="14"
        cy="14"
        r={DOWNLOAD_RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={DOWNLOAD_RING_LENGTH}
        strokeDashoffset={DOWNLOAD_RING_LENGTH * (1 - share)}
        className="transition-[stroke-dashoffset] duration-300 ease-linear motion-reduce:transition-none"
      />
    </svg>
  )
}

/**
 * While a newer version of Hoot is out, its button at the top of the
 * column's foot, as large as Chats below it: an arrow in a blue circle,
 * which downloads the version and then restarts Hoot into it. While the
 * version downloads, an arc along the circle's edge shows how much has
 * arrived; should Hoot not restart once it has (the user kept it running
 * while agents were being installed or updated), the arrow turns into a
 * restart one, which restarts it; while Hoot restarts, a spinner. Neither
 * downloading nor restarting can be clicked. Its tooltip names what a
 * click does, or how far the download is.
 */
function RailUpdate() {
  const t = useMessages()
  const update = useAppStore((state) => state.update)
  const installUpdate = useAppStore((state) => state.installUpdate)
  if (update.kind === 'none') return null
  const busy = update.kind === 'downloading' || update.kind === 'restarting'
  const [label, description] =
    update.kind === 'available'
      ? [t.updates.update, t.updates.updateToHoot(update.version)]
      : update.kind === 'downloading'
        ? [
            t.updates.downloading(update.percent),
            t.updates.downloadingHoot(update.version, update.percent),
          ]
        : update.kind === 'downloaded'
          ? [t.updates.restartToUpdate, t.updates.restartInto(update.version)]
          : [t.updates.restarting, t.updates.restartingInto(update.version)]
  return (
    <RailTooltip label={<span className="tabular-nums">{label}</span>}>
      <button
        type="button"
        className={cn(BUTTON, 'h-9', busy && 'hover:bg-transparent')}
        onClick={() => {
          if (!busy) installUpdate()
        }}
        aria-disabled={busy || undefined}
        data-testid="update-button"
        data-state={update.kind}
      >
        <span
          aria-hidden
          className={cn('relative grid size-7 place-items-center rounded-full', UPDATE_CIRCLE)}
        >
          {update.kind === 'downloading' && <DownloadRing percent={update.percent} />}
          {update.kind === 'restarting' ? (
            <Spinner className="size-3.5" />
          ) : update.kind === 'downloaded' ? (
            <RotateCwIcon className="size-3.5" strokeWidth={2.25} />
          ) : (
            // Smaller inside the ring.
            <ArrowDownIcon
              className={update.kind === 'downloading' ? 'size-3' : 'size-3.5'}
              strokeWidth={2.25}
            />
          )}
        </span>
        <span className="sr-only">{description}</span>
      </button>
    </RailTooltip>
  )
}

/** The button at the end of the projects that adds a project, with the folder picked. */
function AddProjectButton() {
  const t = useMessages()
  const addProject = useAppStore((state) => state.addProject)
  return (
    <RailTooltip label={t.projects.add} shortcut={formatModShortcut({ key: 'O' })}>
      <button
        type="button"
        className={cn(BUTTON, 'h-9 text-muted-foreground')}
        onClick={() => void addProject()}
        data-testid="add-project"
      >
        <span
          aria-hidden
          className="grid size-8 place-items-center rounded-[10px] border-[1.5px] border-dashed border-sidebar-border"
        >
          <PlusIcon className="size-4" />
        </span>
        <span className="sr-only">{t.projects.add}</span>
      </button>
    </RailTooltip>
  )
}

/**
 * One of the buttons at the foot of the column, as large as a project's,
 * whose bar is as long when it is chosen: its icon, and whatever needs to be
 * seen there; its name in its tooltip.
 */
function RailFootButton({
  icon,
  label,
  shortcut,
  chosen = false,
  onClick,
  testId,
  children,
}: {
  icon: ReactNode
  label: string
  shortcut?: string
  chosen?: boolean
  onClick: () => void
  testId: string
  children?: ReactNode
}) {
  return (
    <RailTooltip label={label} shortcut={shortcut}>
      <button
        type="button"
        className={cn(BUTTON, 'h-9 [&>svg]:size-4', chosen && CHOSEN)}
        onClick={onClick}
        aria-current={chosen || undefined}
        data-testid={testId}
        data-chosen={chosen}
      >
        {icon}
        <span className="sr-only">{label}</span>
        {children}
      </button>
    </RailTooltip>
  )
}

/**
 * While chats run: the light of their most pressing state, at the bottom
 * right of Chats' icon, as a project's is at its badge's.
 */
function ChatsLight() {
  const states = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => session.chatId !== null)
        .map((session) => sessionState(session)),
    ),
  )
  const summary = sessionsSummary(states)
  return (
    summary && (
      <CornerLight
        summary={summary}
        className="right-0.5 bottom-0.5"
        testId="sidebar-tab-chats-light"
      />
    )
  )
}

/** Chats at the foot of the column, which shows the chats beside the column. */
function ChatsButton() {
  const t = useMessages()
  const chosen = useAppStore((state) => state.sidebarTab === 'chats')
  const setSidebarTab = useAppStore((state) => state.setSidebarTab)
  return (
    <RailFootButton
      icon={<MessageSquareIcon />}
      label={t.sidebar.chats}
      chosen={chosen}
      onClick={() => setSidebarTab('chats')}
      testId="sidebar-tab-chats"
    >
      <ChatsLight />
    </RailFootButton>
  )
}

/**
 * The column at the sidebar's left, which chooses what the sidebar shows
 * beside it: each of this computer's projects, which drag into another
 * order, then under the name of each other computer added, its projects, in
 * the order they have there, then the button that adds a project, which
 * scroll together; at its foot, the update button while a newer version of
 * Hoot is out, then Chats, and Settings, which takes the place of the
 * sidebar, the main area and the navigation. Its tooltips wait as the top
 * row's do.
 */
export function ProjectRail() {
  const t = useMessages()
  const tab = useAppStore((state) => state.sidebarTab)
  const computers = useComputers()
  const shown = useSidebarProject()
  const showSettings = useAppStore((state) => state.showSettings)
  const chosenRoot = tab === 'projects' ? (shown?.root ?? null) : null
  return (
    <nav
      aria-label={t.sidebar.projects}
      className="flex shrink-0 flex-col border-r border-sidebar-border"
      style={{ width: PROJECT_RAIL_WIDTH }}
      data-testid="project-rail"
    >
      <TooltipProvider delay={700} timeout={300}>
        {/* The chosen button's bar stands in its padding, at the column's left edge. */}
        <div className="no-scrollbar flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto pt-1 pb-2 pl-px">
          <RailProjects chosenRoot={chosenRoot} />
          {computers.map((computer) => (
            <RailComputer key={computer.id} computer={computer} chosenRoot={chosenRoot} />
          ))}
          <AddProjectButton />
        </div>
        <div className="flex shrink-0 flex-col items-center gap-2 pt-2 pb-2.5 pl-px">
          <RailUpdate />
          <ChatsButton />
          <RailFootButton
            icon={<SettingsIcon />}
            label={t.sidebar.settings}
            shortcut={formatModShortcut({ key: ',' })}
            onClick={() => showSettings()}
            testId="sidebar-settings"
          />
        </div>
      </TooltipProvider>
    </nav>
  )
}
