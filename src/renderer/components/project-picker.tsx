import {
  AutoScrollActivator,
  closestCenter,
  DndContext,
  useSensor,
  useSensors,
  type Active,
  type Modifier,
  type Over,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { PlusSignIcon, SearchIcon, Tick02Icon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { dragAccessibility } from '../lib/drag-accessibility'
import { DragSensor } from '../lib/drag-sensor'
import { useMessages } from '../lib/messages'
import { sessionsSummary } from '../lib/session-state'
import { formatModShortcut } from '../lib/shortcuts'
import { projectGroups, type SidebarProject } from '../lib/sidebar-project'
import { cn } from '../lib/utils'
import { focusAfterOverlay, sidebarShown, useAppStore } from '../store/app-store'
import { ComputerTitle } from './computer-group'
import { Icon } from './icon'
import { contextMenuParts } from './menu-parts'
import { FRAME_BUTTON_CLASS } from './navigation-button'
import { NeedsYouLight } from './needs-you'
import { ProjectGlyph } from './project-glyph'
import { ProjectMenuEntries } from './project-item'
import { StateLight } from './state-light'
import { Button } from './ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from './ui/sidebar'
import { useComputers, useSessionStates, useSidebarProject } from './use-sidebar-project'

/** What the list gives each of its lines. */
interface LineProps extends ComponentProps<'div'> {
  /** Whether it is the one that Enter takes. */
  active: boolean
  onPoint: () => void
  onTake: () => void
}

/** A line of the list, which the pointer chooses and a click takes. */
function Line({ active, onPoint, onTake, className, ...props }: LineProps) {
  return (
    <div
      {...props}
      role="option"
      aria-selected={active}
      className={cn(
        'flex h-7.5 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-[0.8125rem] select-none aria-selected:bg-accent aria-selected:text-accent-foreground data-popup-open:bg-accent',
        className,
      )}
      onPointerMove={onPoint}
      onClick={onTake}
    />
  )
}

interface ProjectLineProps extends LineProps {
  entry: SidebarProject
  /** Whether it is the project the sidebar shows. */
  shown: boolean
  /** Closes the list. */
  onClose: () => void
}

/**
 * A project's line: its icon and its name, faded while its computer is not
 * connected; and at its end, a check for the project shown, and for another,
 * while sessions are open in it, the light of their most pressing state. Its
 * context menu is that of the project's row in the sidebar.
 */
function ProjectLine({ entry, shown, onClose, ...props }: ProjectLineProps) {
  const summary = sessionsSummary(useSessionStates(entry.root))
  return (
    <ContextMenu
      onOpenChange={(open, { reason }) => {
        if (!open && reason === 'item-press') onClose()
      }}
    >
      <ContextMenuTrigger
        render={<Line {...props} />}
        aria-current={shown || undefined}
        data-testid="project-picker-project"
        data-project-root={entry.root}
      >
        <span
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2',
            entry.kind === 'remote' && entry.computer.connection !== 'connected' && 'opacity-50',
          )}
        >
          <ProjectGlyph icon={entry.project.icon} className="opacity-70" />
          <span className="truncate" data-user-text="">
            {entry.project.name}
          </span>
        </span>
        <span className="grid size-4 shrink-0 place-items-center">
          {shown ? (
            <Icon icon={Tick02Icon} className="size-3.5" />
          ) : (
            summary && (
              <>
                <StateLight state={summary.state} testId="project-picker-light" />
                <span className="sr-only">{summary.description}</span>
              </>
            )
          )}
        </span>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
        <ProjectMenuEntries
          components={contextMenuParts}
          project={entry}
          testId="project-picker-context"
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** The line of a project of this computer's, which drags to another place (see `SortableLines`). */
function SortableProjectLine(props: ProjectLineProps) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: props.entry.root,
  })
  return (
    <ProjectLine
      {...props}
      {...listeners}
      ref={setNodeRef}
      // Over the lines it passes, which do not show through.
      className={cn(isDragging && 'z-1 bg-popover! shadow-sm ring-1 ring-foreground/10')}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    />
  )
}

/** The name of a project's line that is dragged, or passed. */
const projectName = ({ id }: Active | Over) =>
  useAppStore.getState().projects.find((project) => project.root === String(id))?.name

/** Up and down only, among the lines it is one of and in sight. */
const amongLines: Modifier = ({
  transform,
  draggingNodeRect: line,
  containerNodeRect: lines,
  scrollableAncestorRects: [list],
}) => {
  if (line === null || lines === null || list === undefined) return { ...transform, x: 0 }
  const top = Math.max(lines.top, list.top)
  const bottom = Math.min(lines.bottom, list.bottom)
  const y = Math.max(top - line.top, Math.min(bottom - line.bottom, transform.y))
  return { ...transform, x: 0, y }
}

/**
 * This computer's projects' lines, by their `roots`, each of which drags to
 * another place among them, the others making room. Near the list's ends, the
 * dragged one scrolls it.
 */
function SortableLines({
  roots,
  onDrag,
  children,
}: {
  roots: string[]
  /** Told the project dragged, by its root, and `null` once it is let go of. */
  onDrag: (root: string | null) => void
  children: ReactNode
}) {
  const t = useMessages()
  const moveProject = useAppStore((state) => state.moveProject)
  // A press that moves the pointer less than 6px is a click.
  const sensors = useSensors(useSensor(DragSensor, { activationConstraint: { distance: 6 } }))
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[amongLines]}
      accessibility={dragAccessibility(t, projectName)}
      // Slowly enough to stop at a place among many.
      autoScroll={{ activator: AutoScrollActivator.DraggableRect, acceleration: 3 }}
      onDragStart={({ active }) => onDrag(String(active.id))}
      onDragEnd={({ active, over }) => {
        onDrag(null)
        if (over !== null) moveProject(String(active.id), String(over.id))
      }}
      onDragCancel={() => onDrag(null)}
    >
      <SortableContext items={roots} strategy={verticalListSortingStrategy}>
        <div className="flex flex-col">{children}</div>
      </SortableContext>
    </DndContext>
  )
}

/**
 * The list of projects: this computer's, which drag into another order, then
 * each other computer's under its title, and at its foot, what adds one. The
 * field over them, which has the keyboard focus, finds projects by their
 * names, or their computers' (see `projectGroups`). One line is chosen, at
 * first the project shown, and once something is typed, the first one found;
 * the arrow keys and the pointer choose another. Enter or a click takes it.
 */
function ProjectList({ onClose }: { onClose: () => void }) {
  const t = useMessages()
  const projects = useAppStore((state) => state.projects)
  const computers = useComputers()
  const shown = useSidebarProject()
  const showSidebarProject = useAppStore((state) => state.showSidebarProject)
  const addProject = useAppStore((state) => state.addProject)
  const [text, setText] = useState('')
  /** The line the arrow keys or the pointer chose, as in `lines`; `undefined` until then. */
  const [chosen, setChosen] = useState<string | null>()
  const [dragged, setDragged] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const id = useId()

  const groups = projectGroups(projects, computers, text)
  /** What can be taken: the projects, by their roots, and `null` for adding one. */
  const lines = [...groups.flatMap((group) => group.projects.map(({ root }) => root)), null]
  const first = text.trim() === '' && shown !== null ? shown.root : lines[0]!
  const active = chosen !== undefined && lines.includes(chosen) ? chosen : first
  const idOf = (line: string | null) => `${id}-${lines.indexOf(line)}`

  const scrollTo = (line: string | null) =>
    document.getElementById(idOf(line))?.scrollIntoView({ block: 'nearest' })

  // As it opens, before it is drawn.
  const open = useRef(() => {
    field.current?.focus({ preventScroll: true })
    scrollTo(active)
  })
  useLayoutEffect(() => open.current(), [])

  const take = (line: string | null) => {
    onClose()
    if (line === null) void addProject()
    else showSidebarProject(line)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      take(active)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    const next = lines.at((lines.indexOf(active) + step) % lines.length)!
    setChosen(next)
    scrollTo(next)
  }

  const lineProps = (line: string | null) => ({
    id: idOf(line),
    active: line === active,
    // While one is dragged, it stays the one chosen.
    onPoint: () => setChosen(dragged ?? line),
    onTake: () => take(line),
  })
  const projectLineProps = (entry: SidebarProject) => ({
    ...lineProps(entry.root),
    entry,
    shown: entry.root === shown?.root,
    onClose,
  })

  return (
    <>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
        <Icon icon={SearchIcon} className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          ref={field}
          value={text}
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-label={t.tasks.searchProjects}
          aria-expanded
          aria-controls={id}
          aria-activedescendant={idOf(active)}
          placeholder={t.tasks.searchProjects}
          className="min-w-0 flex-1 bg-transparent text-[0.8125rem] outline-none placeholder:text-muted-foreground"
          onChange={(event) => {
            setText(event.target.value)
            setChosen(undefined)
          }}
          onKeyDown={onKeyDown}
          data-testid="project-picker-field"
        />
      </div>
      <div
        id={id}
        role="listbox"
        aria-label={t.sidebar.projects}
        className="flex min-h-0 flex-col"
        // The keyboard focus stays in the field.
        onMouseDown={(event) => event.preventDefault()}
      >
        {/* So high that a line of a longer list is cut off, which shows that there are more. */}
        <div className="flex max-h-110 min-h-0 flex-col overflow-y-auto overscroll-contain px-1 fade-y-2/popover before:-mb-1 after:-mt-1">
          {groups.map(({ computer, projects: entries }) =>
            computer === null ? (
              <SortableLines key="" roots={entries.map(({ root }) => root)} onDrag={setDragged}>
                {entries.map((entry) => (
                  <SortableProjectLine key={entry.root} {...projectLineProps(entry)} />
                ))}
              </SortableLines>
            ) : (
              <div key={computer.id} role="group" aria-label={computer.name}>
                <ComputerTitle
                  computer={computer}
                  finalFocus={() => focusAfterOverlay() && field.current}
                  className="h-7 pt-1 text-muted-foreground"
                />
                {entries.map((entry) => (
                  <ProjectLine key={entry.root} {...projectLineProps(entry)} />
                ))}
              </div>
            ),
          )}
          {groups.length === 0 && (
            <p className="flex h-7.5 items-center px-2 text-[0.8125rem] text-muted-foreground">
              {t.common.noMatches}
            </p>
          )}
        </div>
        <div className="shrink-0 border-t p-1">
          <Line {...lineProps(null)} data-testid="add-project">
            <Icon icon={PlusSignIcon} className="size-4 shrink-0 opacity-70" />
            <span className="min-w-0 flex-1 truncate">{t.projects.add}</span>
            <span className="text-xs text-muted-foreground">{formatModShortcut({ key: 'O' })}</span>
          </Line>
        </div>
      </div>
    </>
  )
}

/**
 * The project the sidebar shows, by its icon and name, on a button that opens
 * the list of all of them (see `ProjectList`), as wide as the button is, or
 * wider than a narrow one. Without a project, it is called what it lists, and
 * without another computer either, which the list holds too, it opens nothing.
 * Its context menu is that of the project's row. `item` is what holds the
 * button, and `button` how it looks there; `light` stands after the name.
 */
function ProjectPicker({
  item,
  button,
  light,
}: {
  item: ReactElement
  button: ReactElement
  light?: ReactNode
}) {
  const t = useMessages()
  const shown = useSidebarProject()
  const computers = useComputers()
  const opened = useAppStore((state) => state.opened)
  const [open, setOpen] = useState(false)
  return (
    <ContextMenu disabled={shown === null}>
      <ContextMenuTrigger render={item}>
        {/* Modal, so that a press on a web page beside it closes it too. */}
        <Popover modal open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={button}
            disabled={shown === null && computers.length === 0}
            data-testid="project-picker"
          >
            {/* Blank until the projects are known, as the main area is. */}
            {(shown !== null || opened) && (
              <>
                <ProjectGlyph icon={shown?.project.icon ?? null} />
                <span className="min-w-0 flex-1 truncate font-medium" data-user-text="">
                  {shown?.project.name ?? t.sidebar.projects}
                </span>
                {light}
                <Icon icon={UnfoldMoreIcon} className="size-3.5! text-muted-foreground" />
              </>
            )}
          </PopoverTrigger>
          <PopoverContent
            align="start"
            // In the window's top row, it lies partly over what drags the window.
            className="max-h-(--available-height) w-(--anchor-width) min-w-56 gap-0 overflow-hidden p-0 [app-region:no-drag]"
            initialFocus={false}
            finalFocus={focusAfterOverlay}
            // A dialog that opens over it, as by a shortcut, takes its place.
            onBlur={({ currentTarget, relatedTarget }) => {
              const dialog = relatedTarget?.closest('[role=dialog]') ?? currentTarget
              if (dialog !== currentTarget) setOpen(false)
            }}
            aria-label={t.sidebar.projects}
            data-testid="project-picker-list"
          >
            <ProjectList onClose={() => setOpen(false)} />
          </PopoverContent>
        </Popover>
      </ContextMenuTrigger>
      {shown !== null && (
        <ContextMenuContent
          className="w-auto min-w-48 [app-region:no-drag]"
          finalFocus={focusAfterOverlay}
        >
          <ProjectMenuEntries
            components={contextMenuParts}
            project={shown}
            testId="project-picker-context"
          />
        </ContextMenuContent>
      )}
    </ContextMenu>
  )
}

/** The sidebar's first row: the project it shows, which opens the list of all of them. */
export function ProjectPickerRow() {
  const shown = useAppStore(sidebarShown)
  return (
    <SidebarGroup className="shrink-0 pb-0">
      <SidebarMenu>
        <ProjectPicker
          // Another one as the sidebar closes, whose list does so with it.
          key={String(shown)}
          item={<SidebarMenuItem />}
          button={
            <SidebarMenuButton className="h-9 text-sidebar-accent-foreground data-popup-open:bg-sidebar-accent" />
          }
        />
      </SidebarMenu>
    </SidebarGroup>
  )
}

/** The same in the window's top row, for while the sidebar is closed, with the light of Needs you, which then does not show. */
export function ProjectPickerButton() {
  // The sidebar has it too while it is out over the page. Its place in the row stays.
  const inSidebar = useAppStore((state) => state.floating === 'sidebar')
  return (
    <ProjectPicker
      item={
        <div
          className={cn(
            'flex min-w-0 transition-[opacity,visibility] duration-200 [app-region:no-drag]',
            inSidebar && 'invisible opacity-0',
          )}
        />
      }
      button={
        <Button
          variant="ghost"
          className={cn(
            FRAME_BUTTON_CLASS,
            'h-7 max-w-52 min-w-0 shrink gap-1.5 px-1.5 text-[0.8125rem] text-accent-foreground aria-expanded:text-accent-foreground',
          )}
        />
      }
      light={<NeedsYouLight />}
    />
  )
}
