import { ChevronDownIcon, FolderClosedIcon, FolderOpenIcon, SearchIcon, XIcon } from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from 'react'
import { searchable } from '../../shared/search'
import { projectLabel } from '../lib/issue-projects'
import { useMessages } from '../lib/messages'
import { sessionsSummary, type SessionState } from '../lib/session-state'
import type { ProjectTabs, SidebarProject } from '../lib/sidebar-project'
import { cn } from '../lib/utils'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { BUTTON_CLASS } from './navigation-button'
import { StateLight } from './state-light'
import { Button } from './ui/button'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { useSessionStates } from './use-sidebar-project'

/** The states of a session that call for the user, who does not see them while its project's tab is hidden. */
const CALLING: ReadonlySet<SessionState> = new Set([
  'waiting',
  'ended-unexpectedly',
  'error',
  'done',
])

/** What the menu calls a project: with its computer's name before it for another computer's. */
function nameOf(entry: SidebarProject): string {
  return projectLabel({
    name: entry.project.name,
    computer: entry.kind === 'remote' ? entry.computer : null,
  })
}

/**
 * The button that opens the menu, with a light at its corner while a session
 * calls for the user in one of the projects whose tabs are hidden: the most
 * pressing one's. Its chevron dips each time a tab goes into the menu.
 */
function MenuButton({
  hiddenProjects,
  ...props
}: { hiddenProjects: readonly SidebarProject[] } & ComponentProps<typeof Button>) {
  const t = useMessages()
  const states = useSessionStates(hiddenProjects.map(({ root }) => root))
  const summary = sessionsSummary(states.filter((state) => CALLING.has(state)))
  const chevronRef = useRef<SVGSVGElement>(null)
  const count = useAppStore((state) => state.hiddenProjects.size)
  const countBefore = useRef(count)

  useEffect(() => {
    const isMore = count > countBefore.current
    countBefore.current = count
    if (!isMore || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    chevronRef.current?.animate(
      { translate: ['0 0', '0 2.5px', '0 0'] },
      { duration: 260, easing: 'ease-out' },
    )
  }, [count])

  return (
    <Button
      {...props}
      variant="ghost"
      size="icon-sm"
      className={cn(
        BUTTON_CLASS,
        'relative z-1 [app-region:no-drag] data-popup-open:bg-foreground/5 dark:data-popup-open:bg-foreground/6',
      )}
      aria-label={
        summary === null
          ? t.sidebar.projects
          : `${t.sidebar.projects}${t.common.comma}${summary.description}`
      }
      data-testid="project-tabs-menu"
    >
      <ChevronDownIcon ref={chevronRef} />
      {summary !== null && (
        <span className="absolute -top-px -right-px grid size-3.5 place-items-center rounded-full bg-sidebar">
          <StateLight state={summary.state} className="scale-90" testId="project-tabs-menu-light" />
        </span>
      )}
    </Button>
  )
}

/**
 * A project in the menu: its folder, open for the one shown, its name, and
 * while sessions are open in it, the light of their most pressing state.
 * Picking it shows the project. With `onHide`, a button that hides its tab
 * takes the light's place under the pointer.
 */
function ProjectOption({
  entry,
  shown,
  active,
  onPoint,
  onPick,
  onHide,
  ...props
}: {
  entry: SidebarProject
  shown: boolean
  active: boolean
  onPoint: () => void
  onPick: () => void
  onHide: (() => void) | null
} & ComponentProps<'div'>) {
  const t = useMessages()
  const summary = sessionsSummary(useSessionStates([entry.root]))
  const Folder = shown ? FolderOpenIcon : FolderClosedIcon
  return (
    <div
      {...props}
      role="option"
      aria-selected={active}
      className="group/option flex h-7 shrink-0 cursor-default items-center gap-2 rounded-md px-1.5 text-[13px] select-none aria-selected:bg-accent aria-selected:text-accent-foreground"
      // The keyboard focus stays in the field.
      onMouseDown={(event) => event.preventDefault()}
      onPointerMove={onPoint}
      onClick={onPick}
      data-testid="project-tabs-menu-project"
      data-project-root={entry.root}
      data-hidden={onHide === null || undefined}
    >
      <span
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2',
          entry.kind === 'remote' && entry.computer.connection !== 'connected' && 'opacity-50',
        )}
      >
        <Folder className="size-4 shrink-0 opacity-70" />
        <span className="truncate" data-user-text="">
          {nameOf(entry)}
        </span>
      </span>
      <span className="relative grid size-3 shrink-0 place-items-center">
        {summary !== null && (
          <>
            <StateLight
              state={summary.state}
              className={cn(onHide !== null && 'group-hover/option:invisible')}
              testId="project-tabs-menu-project-light"
            />
            <span className="sr-only">{summary.description}</span>
          </>
        )}
        {onHide !== null && (
          <Button
            variant="ghost"
            size="icon-xs"
            tabIndex={-1}
            className="pointer-events-none absolute size-5 rounded-md bg-clip-border text-foreground opacity-0 transition-none group-hover/option:pointer-events-auto group-hover/option:opacity-100 hover:bg-accent dark:hover:bg-accent"
            onClick={(event) => {
              event.stopPropagation()
              onHide()
            }}
            aria-label={t.projects.hideTab}
            data-testid="project-tabs-menu-hide"
          >
            <XIcon className="size-[12.67px] opacity-50" strokeWidth={1.77} />
          </Button>
        )}
      </span>
    </div>
  )
}

/**
 * What the button opens: a field over all projects, those whose tabs are
 * hidden before those with one. What is typed in the field is looked for in
 * their names. The first one found is chosen; the arrow keys and the pointer
 * choose another, while the keyboard focus stays in the field.
 */
function ProjectsPanel({
  tabs,
  hidden,
  shown,
  onPick,
}: ProjectTabs & { onPick: (root: string) => void }) {
  const t = useMessages()
  const hideProject = useAppStore((state) => state.hideProject)
  const [text, setText] = useState('')
  /** The project the arrow keys or the pointer chose, by its root. */
  const [chosen, setChosen] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const id = useId()

  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), [])

  const typed = searchable(text.trim())
  const found = (entries: readonly SidebarProject[]) =>
    entries.filter((entry) => searchable(nameOf(entry)).includes(typed))
  const groups = [
    { key: 'hidden', label: t.projects.hiddenTabs, entries: found(hidden) },
    { key: 'shown', label: t.projects.shownTabs, entries: found(tabs) },
  ].filter(({ entries }) => entries.length > 0)
  const listed = groups.flatMap(({ entries }) => entries)
  const active = listed.find(({ root }) => root === chosen) ?? listed[0]
  const idOf = (entry: SidebarProject) => `${id}-${listed.indexOf(entry)}`

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || active === undefined) return
    if (event.key === 'Enter') {
      event.preventDefault()
      onPick(active.root)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    const next = listed.at((listed.indexOf(active) + step) % listed.length)!
    setChosen(next.root)
    document.getElementById(idOf(next))?.scrollIntoView({ block: 'nearest' })
  }

  const hide = (root: string) => {
    hideProject(root)
    // The terminal shown in place of one of a project just hidden took it.
    setTimeout(() => field.current?.focus({ preventScroll: true }), 0)
  }

  return (
    <>
      <div className="flex h-8 shrink-0 items-center gap-2 border-b px-2.5">
        <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          ref={field}
          value={text}
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-label={t.tasks.searchProjects}
          aria-expanded
          aria-controls={id}
          aria-activedescendant={active && idOf(active)}
          placeholder={t.tasks.searchProjects}
          className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
          onChange={(event) => {
            setText(event.target.value)
            setChosen(null)
          }}
          onKeyDown={onKeyDown}
          data-testid="project-tabs-menu-field"
        />
      </div>
      <div
        id={id}
        role="listbox"
        aria-label={t.sidebar.projects}
        className="flex max-h-96 min-h-0 flex-col overflow-y-auto p-1"
      >
        {groups.map(({ key, label, entries }) => (
          <div key={key} role="group" aria-label={label} className="flex shrink-0 flex-col">
            <p aria-hidden className="px-1.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">
              {label}
            </p>
            {entries.map((entry) => (
              <ProjectOption
                key={entry.root}
                id={idOf(entry)}
                entry={entry}
                shown={entry.root === shown?.root}
                active={entry === active}
                onPoint={() => setChosen(entry.root)}
                onPick={() => onPick(entry.root)}
                onHide={key === 'shown' && tabs.length > 1 ? () => hide(entry.root) : null}
              />
            ))}
          </div>
        ))}
        {listed.length === 0 && (
          <p className="px-1.5 py-1.5 text-[13px] text-muted-foreground">{t.common.noMatches}</p>
        )}
      </div>
    </>
  )
}

/**
 * The button before the first project's tab, and the menu it opens: every
 * project, to find one by typing and show it (see `ProjectsPanel`). A tab
 * that is hidden goes into it, and comes back as its project is shown again.
 */
export function ProjectTabsMenu(projects: ProjectTabs) {
  const t = useMessages()
  const showSidebarProject = useAppStore((state) => state.showSidebarProject)
  const [open, setOpen] = useState(false)
  return (
    // Modal, so that a press on a web page below it closes it too.
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<MenuButton hiddenProjects={projects.hidden} disabled={projects.shown === null} />}
      />
      <PopoverContent
        align="start"
        className="max-h-(--available-height) gap-0 p-0 [app-region:no-drag]"
        initialFocus={false}
        finalFocus={focusAfterOverlay}
        aria-label={t.sidebar.projects}
        data-testid="project-tabs-menu-panel"
      >
        <ProjectsPanel
          {...projects}
          onPick={(root) => {
            showSidebarProject(root)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
