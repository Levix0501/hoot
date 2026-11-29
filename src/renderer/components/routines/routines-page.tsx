import {
  CopyIcon,
  EllipsisIcon,
  FolderIcon,
  GlobeIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SquarePenIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { filterRoutines, sortRoutines, type Routine } from '../../../shared/routines'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { useRoutinesStore } from '../../store/routines-store'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { dropdownMenuParts } from '../menu-parts'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from '../ui/empty'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { useTopRowInset } from '../window-navigation'
import {
  DeleteRoutineDialog,
  RoutineComposerDialog,
  type RoutineEditorTarget,
} from './routine-editor'
import {
  RoutineAgentFilter,
  RoutineAgentTag,
  RoutineProjectTag,
  RoutineRunButton,
} from './routine-pickers'

/** Selected chip in the project strip: `'all'`, `'global'`, or a project id. */
type ProjectChip = 'all' | 'global' | number

function RoutineCard({
  routine,
  onEdit,
  onDelete,
}: {
  routine: Routine
  onEdit(): void
  onDelete(): void
}) {
  const duplicateRoutine = useRoutinesStore((state) => state.duplicateRoutine)
  const togglePin = useRoutinesStore((state) => state.togglePin)
  const runRoutine = useRoutinesStore((state) => state.runRoutine)

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={onEdit}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onEdit()
        }
      }}
      className="group/card flex cursor-default flex-col gap-3 rounded-xl border bg-card p-4 text-left transition-colors outline-none hover:border-foreground/15 hover:bg-muted/20 focus-visible:ring-2 focus-visible:ring-ring/50"
      data-testid={`routine-card-${routine.id}`}
    >
      <div className="flex items-center gap-1.5">
        {routine.pinned && <PinIcon className="size-3 shrink-0 text-muted-foreground" />}
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{routine.name}</h3>
        <span
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Actions for ${routine.name}`}
                  className="text-muted-foreground opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"
                />
              }
            >
              <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44 [app-region:no-drag]">
              <DropdownMenuItem onClick={onEdit}>
                <PencilIcon />
                Edit
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <PlayIcon />
                  Run with
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-auto min-w-48 [app-region:no-drag]">
                  <ChatAgentMenuEntries
                    components={dropdownMenuParts}
                    onSelect={(agentId) => void runRoutine(routine.id, { agentId })}
                    testId="routine-card-agent"
                  />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void togglePin(routine.id)}>
                {routine.pinned ? <PinOffIcon /> : <PinIcon />}
                {routine.pinned ? 'Unpin' : 'Pin'}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void duplicateRoutine(routine.id)}>
                <CopyIcon />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onDelete}>
                <Trash2Icon />
                Delete…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>

      <p className="line-clamp-3 min-h-[3.6rem] font-mono text-xs/relaxed text-muted-foreground">
        {routine.prompt}
      </p>

      <div className="mt-auto flex items-end gap-2 border-t border-border/60 pt-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <RoutineProjectTag projectId={routine.projectId} target={routine.target} />
          <RoutineAgentTag agentId={routine.agentId} />
        </div>
        <RoutineRunButton
          routine={routine}
          className="group-hover/card:border-transparent group-hover/card:bg-primary! group-hover/card:text-primary-foreground! group-hover/card:hover:bg-primary/85!"
        />
      </div>
    </article>
  )
}

function projectChipClass(active: boolean): string {
  return cn(
    'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
    active
      ? 'bg-primary text-primary-foreground'
      : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground',
  )
}

/**
 * The Routines page: a scannable card deck for user-defined repeatable agent
 * routines across projects or globally.
 */
export function RoutinesPage() {
  const inset = useTopRowInset()
  const projects = useAppStore((state) => state.projects)
  const routines = useRoutinesStore((state) => state.routines)
  const loaded = useRoutinesStore((state) => state.loaded)
  const loadRoutines = useRoutinesStore((state) => state.loadRoutines)

  const [chip, setChip] = useState<ProjectChip>('all')
  const [agentFilter, setAgentFilter] = useState<string | 'default' | null>(null)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<RoutineEditorTarget>(null)
  const [deleting, setDeleting] = useState<Routine | null>(null)

  useEffect(() => {
    void loadRoutines()
  }, [loadRoutines])

  const activeChip: ProjectChip =
    typeof chip === 'number' && !projects.some((project) => project.id === chip) ? 'all' : chip

  const filtered = useMemo(() => {
    const projectChoices =
      activeChip === 'all' ? [] : activeChip === 'global' ? [null] : [activeChip]
    return sortRoutines(
      filterRoutines(routines, {
        projects: projectChoices,
        agent: agentFilter,
        query,
      }),
    )
  }, [routines, activeChip, agentFilter, query])

  const defaultProjectForNew = typeof activeChip === 'number' ? activeChip : null
  const globalCount = routines.filter((routine) => routine.projectId === null).length
  const hasActiveFilters = activeChip !== 'all' || agentFilter !== null || query.trim() !== ''

  const clearFilters = () => {
    setChip('all')
    setAgentFilter(null)
    setQuery('')
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
      data-testid="routines-page"
    >
      <header
        className="flex h-11.5 shrink-0 items-center gap-2 pr-[calc(--spacing(4)+var(--window-controls-width))] pl-4 text-sm transition-[padding] duration-200 ease-linear [app-region:drag]"
        style={{ paddingLeft: inset }}
        data-testid="routines-top-row"
      >
        <span className="font-medium">Routines</span>
        <div className="min-w-2 flex-1" />

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0 [app-region:no-drag]"
                aria-label="New routine"
                onClick={() => setEditor({ kind: 'new', projectId: defaultProjectForNew })}
                data-testid="new-routine-button"
              />
            }
          >
            <SquarePenIcon />
          </TooltipTrigger>
          <TooltipContent side="left">New routine</TooltipContent>
        </Tooltip>
      </header>

      <div className="flex shrink-0 items-center gap-2 px-5 pb-3">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
          <button
            type="button"
            onClick={() => setChip('all')}
            className={projectChipClass(activeChip === 'all')}
            data-testid="routine-filter-all"
          >
            All
            <span className="opacity-65 tabular-nums">{routines.length}</span>
          </button>
          {projects.map((project) => {
            const count = routines.filter((routine) => routine.projectId === project.id).length
            return (
              <button
                key={project.id}
                type="button"
                onClick={() => setChip(project.id)}
                className={projectChipClass(activeChip === project.id)}
                data-testid={`routine-filter-project-${project.id}`}
              >
                <FolderIcon className="size-3" />
                <span className="max-w-32 truncate">{project.name}</span>
                {count > 0 && <span className="opacity-65 tabular-nums">{count}</span>}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setChip('global')}
            className={projectChipClass(activeChip === 'global')}
            data-testid="routine-filter-global"
          >
            <GlobeIcon className="size-3" />
            Global
            {globalCount > 0 && <span className="opacity-65 tabular-nums">{globalCount}</span>}
          </button>
        </div>

        <RoutineAgentFilter value={agentFilter} onChange={setAgentFilter} />

        <div className="relative flex w-44 shrink-0 items-center">
          <SearchIcon className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search…"
            aria-label="Search routines"
            className="h-7 w-full rounded-lg border border-input bg-transparent pr-6 pl-7 text-xs outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/40 dark:bg-input/30"
          />
          {query !== '' && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="absolute right-1.5 flex size-4 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
            >
              <XIcon className="size-3" />
            </button>
          )}
        </div>
      </div>

      <div className="@container/deck min-h-0 flex-1 overflow-y-auto px-5 pb-8">
        <div className="mx-auto w-full max-w-5xl">
          {!loaded ? null : filtered.length === 0 ? (
            <Empty className="py-20">
              <EmptyHeader>
                <EmptyTitle>{hasActiveFilters ? 'No matching routines' : 'No routines'}</EmptyTitle>
              </EmptyHeader>
              <EmptyContent className="flex-row justify-center gap-2">
                {hasActiveFilters && (
                  <Button variant="ghost" size="sm" onClick={clearFilters}>
                    Clear filters
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditor({ kind: 'new', projectId: defaultProjectForNew })}
                >
                  <PlusIcon />
                  New routine
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-3 @xl/deck:grid-cols-2 @4xl/deck:grid-cols-3">
              {filtered.map((routine) => (
                <RoutineCard
                  key={routine.id}
                  routine={routine}
                  onEdit={() => setEditor({ kind: 'edit', routineId: routine.id })}
                  onDelete={() => setDeleting(routine)}
                />
              ))}
              <button
                type="button"
                onClick={() => setEditor({ kind: 'new', projectId: defaultProjectForNew })}
                className="flex min-h-40 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed text-xs font-medium text-muted-foreground transition-colors outline-none hover:border-foreground/25 hover:bg-muted/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                data-testid="routine-deck-add"
              >
                <PlusIcon className="size-4" />
                New routine
              </button>
            </div>
          )}
        </div>
      </div>

      <RoutineComposerDialog target={editor} onClose={() => setEditor(null)} />
      <DeleteRoutineDialog routine={deleting} onClose={() => setDeleting(null)} />
    </div>
  )
}
