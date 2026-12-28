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
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { PlusIcon, XIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import type { Project } from '../../shared/ipc'
import type { ProjectIcon } from '../../shared/project-icons'
import { isRemotePath, remotePath, type RemoteComputer } from '../../shared/remote'
import { dragAccessibility } from '../lib/drag-accessibility'
import { DragSensor } from '../lib/drag-sensor'
import { useMessages } from '../lib/messages'
import { projectInitials } from '../lib/project-badge'
import { sessionsSummary } from '../lib/session-state'
import { formatModShortcut } from '../lib/shortcuts'
import { cn } from '../lib/utils'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { ComputerMenuEntries, computerConnectionText } from './computer-group'
import { contextMenuParts, dropdownMenuParts } from './menu-parts'
import { FRAME_BUTTON_CLASS, NavigationButton } from './navigation-button'
import { ProjectGlyph } from './project-glyph'
import { ProjectTabsMenu } from './project-tabs-menu'
import { ScrollingText } from './scrolling-text'
import { StateLight } from './state-light'
import { Button } from './ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip'
import { useComputers, useProjectTabs, useSessionStates } from './use-sidebar-project'
import { useTopRowInset } from './window-navigation'

/**
 * The shape of the chosen tab, in the color of the main area's card, which it
 * runs into, and within the same line: its upper corners rounded by 10px, its
 * lower ones flaring out by 12px, over its neighbors, which take the pointer
 * there. At the card's corner (`atCorner`), its left side goes straight on as
 * the card's.
 */
function ChosenShape({ atCorner }: { atCorner: boolean }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-x-[3px] inset-y-0">
      <span className="absolute inset-0 rounded-t-[10px] border border-b-0 bg-background" />
      {/*
        Each a square less a quarter of a circle of 12px around its outer
        upper corner, reaching 1px over the line at the shape's side.
      */}
      {!atCorner && (
        <span className="absolute bottom-0 -left-3 size-[13px] rounded-tl-[12px] border-t border-l bg-background [corner-shape:scoop]" />
      )}
      <span className="absolute -right-3 bottom-0 size-[13px] rounded-tr-[12px] border-t border-r bg-background [corner-shape:scoop]" />
    </span>
  )
}

/**
 * What a tab is as wide as: its project's name, and 71px for what is beside
 * it, the icon, the light and the space around them. That has the room of a
 * light also while none shows, as the × takes it under the pointer. Short
 * names leave it wide enough to show the icon, and long ones 238px wide.
 */
function TabWidth({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="invisible block max-w-[238px] overflow-hidden indent-[71px] text-[13px] whitespace-nowrap after:block after:w-[91px]"
    >
      {name}
    </span>
  )
}

/**
 * The part of a tab that is shaded under the pointer, and in whose middle
 * the tab's contents are: as far from the row's top as from its foot, 6px,
 * through which the shape of the chosen tab alone runs on.
 */
const BODY_CLASS = 'absolute inset-x-[3px] top-0 h-7 rounded-[10px]'

/** What gives way to a tab's × where that shows: under the pointer, or with the keyboard focus in the tab. */
const GIVES_WAY = 'group-hover/tab:invisible group-has-focus-visible/tab:invisible'

/** The same on a tab that is not the chosen one, whose × stays away once it is narrow. */
const GIVES_WAY_WHILE_WIDE =
  '@min-[60px]:group-hover/tab:invisible @min-[60px]:group-has-focus-visible/tab:invisible'

/** A project, as its tab shows it. */
interface ProjectTabProps {
  root: string
  name: string
  icon: ProjectIcon | null
  chosen: boolean
  /** Whether it is at the main area's card's corner, whose left side its own is. */
  atCorner?: boolean
  faded?: boolean
}

/**
 * What a project's tab shows, in its shape while it is chosen, and shaded
 * under the pointer otherwise: the project's icon and name, and while
 * sessions are open in it, the light of their most pressing state. As it
 * narrows, it leaves out the icon first, and then shows the project's
 * initials in place of the name, as its badge does, with the light at its
 * upper right. Faded, all but the light, while its computer is not
 * connected. With `closable`, it makes room for the tab's × where that shows
 * (see `ProjectTab`).
 */
function TabFace({
  root,
  name,
  icon,
  chosen,
  atCorner = false,
  faded = false,
  shaded = false,
  closable = false,
}: ProjectTabProps & { shaded?: boolean; closable?: boolean }) {
  const summary = sessionsSummary(useSessionStates([root]))
  const givesWay = closable && (chosen ? GIVES_WAY : GIVES_WAY_WHILE_WIDE)
  return (
    <>
      {chosen ? (
        <ChosenShape atCorner={atCorner} />
      ) : (
        <span
          aria-hidden
          className={cn(
            BODY_CLASS,
            shaded
              ? 'bg-sidebar-accent'
              : 'group-hover/tab:bg-sidebar-accent group-data-popup-open/tab:bg-sidebar-accent',
          )}
        />
      )}
      <span
        className={cn(
          'absolute inset-x-[3px] top-0 flex h-7 items-center gap-2 overflow-hidden px-2 text-[13px] @max-[60px]:px-0',
          chosen
            ? 'text-foreground'
            : shaded
              ? 'text-sidebar-accent-foreground'
              : 'text-sidebar-foreground group-hover/tab:text-sidebar-accent-foreground group-data-popup-open/tab:text-sidebar-accent-foreground',
        )}
      >
        <span
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2 @max-[60px]:justify-center-safe',
            faded && 'opacity-50',
          )}
        >
          <ProjectGlyph icon={icon} className="@max-[90px]:hidden" />
          <ScrollingText className="@max-[60px]:sr-only" fade="1rem" data-testid="project-tab-name">
            {name}
          </ScrollingText>
          <span
            aria-hidden
            className={cn('hidden text-xs font-semibold @max-[60px]:inline', givesWay)}
          >
            {projectInitials(name)}
          </span>
        </span>
        {summary ? (
          <>
            <StateLight
              state={summary.state}
              className={cn(
                'size-3.5 @max-[60px]:absolute @max-[60px]:-top-px @max-[60px]:right-px',
                givesWay,
              )}
              testId="project-tab-light"
            />
            <span className="sr-only">{summary.description}</span>
          </>
        ) : (
          // The room of a light, for the × while it shows.
          closable && (
            <span
              aria-hidden
              className="hidden size-3.5 shrink-0 @min-[60px]:group-hover/tab:block @min-[60px]:group-has-focus-visible/tab:block"
            />
          )
        )}
      </span>
    </>
  )
}

/** Whether a tab is wide enough to show its project's name, which it keeps for screen readers. */
function showsName(tab: Element | undefined): boolean {
  const name = tab?.querySelector('[data-testid=project-tab-name]')
  return name instanceof HTMLElement && name.offsetWidth > 1
}

/**
 * Whether a thin line sets the tab of the project `root`, one of `tabs`, off
 * from the next one, or the last from what follows them, such as the button
 * that adds a project: when neither tab is the chosen one.
 */
function isSeparated(
  tabs: readonly { root: string }[],
  root: string,
  chosenRoot: string | null,
): boolean {
  const index = tabs.findIndex((tab) => tab.root === root)
  return index !== -1 && root !== chosenRoot && tabs[index + 1]?.root !== chosenRoot
}

/** A tab as it lies in the row. */
interface RowTabProps extends ProjectTabProps {
  hidden: boolean
  /** Whether it can be hidden: not the only tab. */
  closable: boolean
  separated: boolean
}

/**
 * A project's tab, which shows it in the sidebar and in the main area. It is
 * as wide as its contents (see `TabWidth`), up to 232px, 6px from the next
 * one. In a row too short for them all, the widest give way first, so that
 * short names stay whole for longest, the chosen one down to 32px and the
 * others on to 8px. Its tooltip gives the project's name while the tab is too
 * narrow for it.
 *
 * Its × hides it, as a middle click and its context menu do: it takes the
 * light's place under the pointer, and on the chosen tab, once that is too
 * narrow for more, the initials' too; on another as narrow, it stays away,
 * so that a click there shows the project. A hidden tab stays in the row
 * without any width, out of reach, so that it narrows as it is hidden, and
 * widens where it was as it comes back. The context menu of a project of
 * this computer's also opens the dialog that edits it.
 */
function ProjectTab({
  root,
  name,
  icon,
  chosen,
  atCorner,
  faded,
  hidden,
  closable,
  separated,
  className,
  ref,
  ...props
}: RowTabProps & ComponentProps<'div'>) {
  const t = useMessages()
  const showSidebarProject = useAppStore((state) => state.showSidebarProject)
  const hideProject = useAppStore((state) => state.hideProject)
  const hideOtherProjects = useAppStore((state) => state.hideOtherProjects)
  const startEditingProject = useAppStore((state) => state.startEditingProject)
  const tabRef = useRef<HTMLDivElement | null>(null)

  // When the tabs do not fit, the chosen one scrolls into view.
  useEffect(() => {
    if (chosen) tabRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [chosen])

  return (
    <ContextMenu>
      <ContextMenuTrigger
        {...props}
        ref={(node) => {
          tabRef.current = node
          if (typeof ref === 'function') ref(node)
          else if (ref) ref.current = node
        }}
        inert={hidden}
        // The 3px at each of its ends are its half of the space between two tabs.
        className={cn(
          'group/tab relative h-full max-w-max min-w-[14px] flex-1 [transition:var(--width-transition)] [--width-transition:max-width_150ms_var(--ease-out)] [app-region:no-drag] [interpolate-size:allow-keywords] motion-reduce:[--width-transition:max-width_0s]',
          chosen ? 'z-1 min-w-[38px]' : 'sidebar-colors',
          hidden && 'max-w-0 min-w-0',
          className,
        )}
        // Pressing it leaves the keyboard focus where it is, as in a terminal.
        onMouseDown={(event) => event.preventDefault()}
        onAuxClick={(event) => {
          if (event.button === 1) hideProject(root)
        }}
        data-scroll-scope=""
        data-testid="project-tab"
        data-project-root={root}
        data-chosen={chosen}
        // The card has no round corner there then (see `MainCard`).
        data-at-corner={(chosen && atCorner) || undefined}
        data-hidden={hidden || undefined}
      >
        <TabWidth name={name} />
        {/* What the tab shows goes by its width, and gives it none. */}
        <span className="@container absolute inset-0">
          <Tooltip
            onOpenChange={(open, details) => {
              if (open && showsName(details.trigger)) details.cancel()
            }}
          >
            <TooltipTrigger
              render={
                <button
                  type="button"
                  className={cn(
                    'group/face absolute inset-0 cursor-default text-left outline-hidden transition-opacity duration-150 ease-out motion-reduce:transition-none',
                    hidden && 'opacity-0',
                  )}
                  onClick={() => showSidebarProject(root)}
                  aria-current={chosen || undefined}
                >
                  <TabFace
                    root={root}
                    name={name}
                    icon={icon}
                    chosen={chosen}
                    atCorner={atCorner}
                    faded={faded}
                    closable={closable}
                  />
                  <span
                    className={cn(
                      BODY_CLASS,
                      'pointer-events-none ring-sidebar-ring ring-inset group-focus-visible/face:ring-2',
                    )}
                  />
                </button>
              }
            />
            <TooltipContent side="bottom" sideOffset={2} data-testid="project-tab-tooltip">
              {name}
            </TooltipContent>
          </Tooltip>
          {/* Under the pointer, over the line that sets the tab before it off. */}
          <span
            aria-hidden
            className="pointer-events-none absolute top-1.5 -left-px hidden h-4 w-px bg-sidebar group-hover/tab:block"
          />
          {separated && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-1.5 right-0 h-4 w-px bg-border group-hover/tab:opacity-0"
              data-testid="project-tab-separator"
            />
          )}
          {closable && (
            <Button
              variant="ghost"
              size="icon-xs"
              // Centered where the light is, whose place it takes.
              className={cn(
                'pointer-events-none absolute top-1 right-2 size-5 rounded-[10px] bg-clip-border opacity-0 transition-none [corner-shape:superellipse(1.5)] group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 group-has-focus-visible/tab:pointer-events-auto group-has-focus-visible/tab:opacity-100 hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent',
                chosen
                  ? 'text-foreground @max-[60px]:inset-x-0 @max-[60px]:mx-auto'
                  : 'text-accent-foreground @max-[60px]:hidden',
              )}
              // Pressing it does not drag the tab.
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => hideProject(root)}
              aria-label={t.projects.hideTab}
              data-testid="project-tab-hide"
            >
              <XIcon className="size-[12.67px] opacity-50" strokeWidth={1.77} />
            </Button>
          )}
        </span>
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-auto min-w-40 [app-region:no-drag]"
        finalFocus={focusAfterOverlay}
      >
        <ContextMenuItem
          disabled={!closable}
          onClick={() => hideProject(root)}
          data-testid="project-tab-context-hide"
        >
          {t.projects.hideTab}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!closable}
          onClick={() => hideOtherProjects(root)}
          data-testid="project-tab-context-hide-others"
        >
          {t.projects.hideOtherTabs}
        </ContextMenuItem>
        {!isRemotePath(root) && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              onClick={() => startEditingProject(root)}
              data-testid="project-tab-context-edit"
            >
              {t.projects.editMenu}
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * The tab of a project of this computer's, which drags to another place (see
 * `LocalTabs`). While it is dragged, the one following the pointer stands for
 * it.
 */
function SortableProjectTab(props: RowTabProps) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: props.root,
    disabled: props.hidden,
  })
  return (
    <ProjectTab
      {...props}
      {...listeners}
      ref={setNodeRef}
      className={cn(isDragging && 'opacity-0')}
      style={{
        transform: CSS.Translate.toString(transform),
        // Beside that of its width, which it would replace.
        transition: transition && `${transition}, var(--width-transition)`,
      }}
    />
  )
}

/**
 * The copy of a tab that follows the pointer while its project is dragged,
 * as wide as the tab: in its shape while it is chosen, else shaded, on the
 * frame's color, so that it hides what it passes over.
 */
function DraggedProjectTab(props: ProjectTabProps) {
  return (
    <div
      className={cn(
        '@container relative size-full cursor-grabbing',
        !props.chosen && 'sidebar-colors',
      )}
      data-testid="project-tab-dragged"
    >
      {!props.chosen && <span aria-hidden className={cn(BODY_CLASS, 'bg-sidebar')} />}
      <TabFace {...props} shaded />
    </div>
  )
}

/** What the row's parts need to know of all its tabs. */
interface TabRowProps {
  chosenRoot: string | null
  /** The roots of the projects whose tabs are hidden. */
  hiddenRoots: ReadonlySet<string>
  /** Whether a tab can be hidden: not while it is the only one. */
  closable: boolean
}

/**
 * This computer's projects' tabs, each of which drags to another place among
 * them, the others making room. The dragged one follows the pointer along
 * the row, no further than they reach, and scrolls the row near its ends;
 * while it is dragged, the pointer shows a grab wherever it is, and no part
 * of the window drags the window. While the sidebar is open, the first of
 * them is at the corner of the main area's card.
 */
function LocalTabs({ chosenRoot, hiddenRoots, closable }: TabRowProps) {
  const t = useMessages()
  const projects = useAppStore((state) => state.projects)
  const moveProject = useAppStore((state) => state.moveProject)
  const sidebarOpen = useAppStore((state) => state.sidebarOpen)
  const tabsRef = useRef<HTMLDivElement>(null)
  // The tab dragged, and the one whose place it is over, by their projects' roots.
  const [drag, setDrag] = useState<{ root: string; place: string } | null>(null)
  // A press that moves the pointer less than 6px is a click.
  const sensors = useSensors(useSensor(DragSensor, { activationConstraint: { distance: 6 } }))
  const projectName = ({ id }: Active | Over) =>
    projects.find((project) => project.root === String(id))?.name

  if (projects.length === 0) return null
  const tabs = projects.filter((project) => !hiddenRoots.has(project.root))
  const dragged = projects.find((project) => project.root === drag?.root)
  // In the order they lie in now.
  const roots = tabs.map((project) => project.root)
  const [firstRoot] =
    drag === null ? roots : arrayMove(roots, roots.indexOf(drag.root), roots.indexOf(drag.place))
  const propsOf = (project: Project): ProjectTabProps => ({
    root: project.root,
    name: project.name,
    icon: project.icon,
    chosen: project.root === chosenRoot,
    atCorner: sidebarOpen && project.root === firstRoot,
  })

  // Left and right only, among these tabs and in sight.
  const keepAmongTabs: Modifier = ({
    transform,
    draggingNodeRect,
    scrollableAncestorRects: [row],
  }) => {
    const first = tabsRef.current?.firstElementChild
    const last = tabsRef.current?.lastElementChild
    const list = tabsRef.current?.parentElement
    if (
      draggingNodeRect === null ||
      row === undefined ||
      !list ||
      !(first instanceof HTMLElement) ||
      !(last instanceof HTMLElement)
    ) {
      return { ...transform, y: 0 }
    }
    // Where they are laid out, whatever room they make for the dragged one.
    const start = row.left - list.scrollLeft
    const left = Math.max(start + first.offsetLeft, row.left)
    const right = Math.min(start + last.offsetLeft + last.offsetWidth, row.right)
    const x = Math.max(
      left - draggingNodeRect.left,
      Math.min(right - draggingNodeRect.right, transform.x),
    )
    return { ...transform, x, y: 0 }
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDrag(null)
    if (over !== null) moveProject(String(active.id), String(over.id))
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[keepAmongTabs]}
      accessibility={dragAccessibility(t, projectName)}
      // By where the dragged tab is, as the pointer can be far from it, and
      // slowly enough to stop at a place among many.
      autoScroll={{ activator: AutoScrollActivator.DraggableRect, acceleration: 3 }}
      onDragStart={({ active }) => setDrag({ root: String(active.id), place: String(active.id) })}
      onDragOver={({ active, over }) =>
        setDrag({ root: String(active.id), place: String((over ?? active).id) })
      }
      onDragEnd={onDragEnd}
      onDragCancel={() => setDrag(null)}
    >
      <SortableContext items={roots} strategy={horizontalListSortingStrategy}>
        <div ref={tabsRef} className="contents">
          {projects.map((project) => (
            <SortableProjectTab
              key={project.root}
              {...propsOf(project)}
              hidden={hiddenRoots.has(project.root)}
              closable={closable}
              // Not while they make room for one another.
              separated={drag === null && isSeparated(tabs, project.root, chosenRoot)}
            />
          ))}
        </div>
      </SortableContext>
      {createPortal(
        <>
          {drag !== null && (
            <div className="fixed inset-0 z-[998] cursor-grabbing [app-region:no-drag]" />
          )}
          <DragOverlay zIndex={999}>
            {dragged && <DraggedProjectTab {...propsOf(dragged)} />}
          </DragOverlay>
        </>,
        document.body,
      )}
    </DndContext>
  )
}

/**
 * The name of another computer, followed, while it is not connected, by how
 * its connection is going. Its menu, also a right click away, reconnects or
 * removes the computer.
 */
function ComputerName({ computer }: { computer: RemoteComputer }) {
  const connection = computerConnectionText(computer)
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div className="flex h-7 shrink-0 items-center px-1.5 [app-region:no-drag]" />}
      >
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                className="flex h-7 max-w-48 cursor-default items-center gap-1.5 rounded-[10px] px-2 text-xs text-muted-foreground ring-inset sidebar-colors outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
                data-testid="project-tabs-computer"
                data-computer-id={computer.id}
              />
            }
          >
            <span className="truncate font-medium">{computer.name}</span>
            {connection !== null && <span className="shrink-0">{connection}</span>}
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-auto min-w-48 [app-region:no-drag]"
            finalFocus={focusAfterOverlay}
          >
            <ComputerMenuEntries components={dropdownMenuParts} computer={computer} />
          </DropdownMenuContent>
        </DropdownMenu>
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-auto min-w-48 [app-region:no-drag]"
        finalFocus={focusAfterOverlay}
      >
        <ComputerMenuEntries components={contextMenuParts} computer={computer} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * Another computer's part of the row: its name, then its projects' tabs, as
 * it listed them last, faded while it is not connected. Its name goes with
 * the last of its tabs as that is hidden.
 */
function ComputerTabs({
  computer,
  chosenRoot,
  hiddenRoots,
  closable,
}: TabRowProps & { computer: RemoteComputer }) {
  const projects = computer.projects.map((project) => ({
    root: remotePath(computer.id, project.root),
    name: project.name,
    icon: project.icon,
  }))
  const tabs = projects.filter((project) => !hiddenRoots.has(project.root))
  return (
    <>
      {(tabs.length > 0 || projects.length === 0) && <ComputerName computer={computer} />}
      {projects.map((project) => (
        <ProjectTab
          key={project.root}
          {...project}
          chosen={project.root === chosenRoot}
          faded={computer.connection !== 'connected'}
          hidden={hiddenRoots.has(project.root)}
          closable={closable}
          separated={isSeparated(tabs, project.root, chosenRoot)}
        />
      ))}
    </>
  )
}

/**
 * The window's top row, on its frame, whose blank parts drag the window.
 * Right of the navigation, which lies over it, it holds the button of the
 * menu that hidden tabs go into; a tab for each of this computer's projects,
 * which drag into another order; then, after the name of each other computer
 * added, its projects' tabs, in the order they have there; and the button
 * that adds a project. The chosen tab, whose project the sidebar shows, runs
 * into the main area's card below. The tabs start at that card's left side
 * while the sidebar is open, and else next to the menu's button. At its right
 * end, the row leaves room for the window's buttons on Windows.
 */
export function ProjectTabs() {
  const t = useMessages()
  const inset = useTopRowInset()
  const addProject = useAppStore((state) => state.addProject)
  const computers = useComputers()
  const projects = useProjectTabs()
  const { shown, tabs, hidden } = projects
  const sidebarOpen = useAppStore((state) => state.sidebarOpen)
  const row: TabRowProps = {
    chosenRoot: shown?.root ?? null,
    hiddenRoots: useMemo(() => new Set(hidden.map(({ root }) => root)), [hidden]),
    closable: tabs.length > 1,
  }
  return (
    <nav
      aria-label={t.sidebar.projects}
      // Over the main area's card, whose upper line the chosen tab covers.
      className="relative z-1 flex h-10 shrink-0 items-center pr-[calc(--spacing(2)+var(--window-controls-width))] text-sidebar-foreground transition-[padding] duration-200 ease-linear [app-region:drag]"
      style={{ paddingLeft: inset }}
      data-testid="project-tabs"
    >
      <TooltipProvider delay={700} timeout={300}>
        <ProjectTabsMenu {...projects} />
        {/*
          The padding at its ends has room for the flares of a chosen tab
          there. It reaches 6px over a button beside it, which is thus 6px
          from the tabs, as another tab would be, and stays out of the area
          that drags the window, which app-region, being inherited, would
          give back what the button before it takes out of it.
        */}
        <div
          className="no-scrollbar relative -mr-1.5 flex h-[34px] min-w-0 self-end scroll-px-[9px] overflow-x-auto px-[9px] transition-[margin] duration-200 ease-linear [app-region:initial] group-data-resizing/sidebar-wrapper:transition-none"
          // After the button's 28px, and 12px before the first tab's side.
          style={{ marginLeft: sidebarOpen ? `calc(var(--sidebar-width) - ${inset + 40}px)` : -6 }}
        >
          <LocalTabs {...row} />
          {computers.map((computer) => (
            <ComputerTabs key={computer.id} computer={computer} {...row} />
          ))}
        </div>
        <NavigationButton label={t.projects.add} shortcut={formatModShortcut({ key: 'O' })}>
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn(FRAME_BUTTON_CLASS, 'relative [app-region:no-drag]')}
            onClick={() => void addProject()}
            aria-label={t.projects.add}
            data-testid="add-project"
          >
            <PlusIcon />
          </Button>
        </NavigationButton>
      </TooltipProvider>
    </nav>
  )
}
