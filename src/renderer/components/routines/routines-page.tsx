import {
  CopyIcon,
  EllipsisIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlayIcon,
  PlusIcon,
  SquarePenIcon,
  Trash2Icon,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  filterRoutines,
  routinePromptPreview,
  sortRoutines,
  type Routine,
} from '../../../shared/routines'
import { projectLabel } from '../../lib/issue-projects'
import { useMessages } from '../../lib/messages'
import { resolveRoutineScope, type RoutineScope } from '../../lib/routine-scopes'
import { useRoutinesStore } from '../../store/routines-store'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { useIssueProjects } from '../issues/use-issue-projects'
import { dropdownMenuParts } from '../menu-parts'
import { RemoteAgentMenuEntries } from '../new-session-menu-entries'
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
import { RoutineFilterBar, type RoutineAgentFilterValue } from './routine-filter-bar'
import {
  RoutineAgentTag,
  RoutineProjectTag,
  RoutineRunButton,
  useRoutineComputer,
} from './routine-pickers'

function RoutineCard({
  routine,
  onEdit,
  onDelete,
}: {
  routine: Routine
  onEdit(): void
  onDelete(): void
}) {
  const t = useMessages()
  const duplicateRoutine = useRoutinesStore((state) => state.duplicateRoutine)
  const togglePin = useRoutinesStore((state) => state.togglePin)
  const runRoutine = useRoutinesStore((state) => state.runRoutine)
  // Another computer's routine runs there, with its agents.
  const computer = useRoutineComputer(routine.id)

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
                  aria-label={t.routines.actions(routine.name)}
                  className="text-muted-foreground opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"
                />
              }
            >
              <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-44 [app-region:no-drag]">
              <DropdownMenuItem onClick={onEdit}>
                <PencilIcon />
                {t.routines.editMenu}
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <PlayIcon />
                  {t.routines.runWith}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-auto min-w-48 [app-region:no-drag]">
                  {computer === null ? (
                    <ChatAgentMenuEntries
                      components={dropdownMenuParts}
                      onSelect={(agentId) => void runRoutine(routine.id, { agentId })}
                      testId="routine-card-agent"
                    />
                  ) : (
                    <RemoteAgentMenuEntries
                      components={dropdownMenuParts}
                      computerId={computer.id}
                      onSelect={(agentId) => void runRoutine(routine.id, { agentId })}
                      testId="routine-card-agent"
                    />
                  )}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void togglePin(routine.id)}>
                {routine.pinned ? <PinOffIcon /> : <PinIcon />}
                {routine.pinned ? t.routines.unpin : t.routines.pin}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void duplicateRoutine(routine.id)}>
                <CopyIcon />
                {t.routines.duplicate}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onDelete}>
                <Trash2Icon />
                {t.routines.deleteMenu}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>

      <p className="line-clamp-3 min-h-[3.6rem] font-mono text-xs/relaxed whitespace-pre-line text-muted-foreground">
        {routinePromptPreview(routine.prompt)}
      </p>

      <div className="mt-auto flex items-end gap-2 border-t border-border/60 pt-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <RoutineProjectTag
            routineId={routine.id}
            projectId={routine.projectId}
            target={routine.target}
          />
          <RoutineAgentTag routineId={routine.id} agentId={routine.agentId} />
        </div>
        <RoutineRunButton
          routine={routine}
          className="group-hover/card:border-transparent group-hover/card:bg-primary! group-hover/card:text-primary-foreground! group-hover/card:hover:bg-primary/85!"
        />
      </div>
    </article>
  )
}

/**
 * The Routines page: a scannable card deck for user-defined repeatable agent
 * routines across projects or globally, of this computer and the others.
 */
export function RoutinesPage() {
  const t = useMessages()
  const inset = useTopRowInset()
  const allProjects = useIssueProjects()
  // Another computer's are named with the computer's name before them.
  const projects = useMemo(
    () => allProjects.map((project) => ({ id: project.id, name: projectLabel(project) })),
    [allProjects],
  )
  const routines = useRoutinesStore((state) => state.routines)
  const loaded = useRoutinesStore((state) => state.loaded)
  const loadRoutines = useRoutinesStore((state) => state.loadRoutines)

  const [scope, setScope] = useState<RoutineScope>('all')
  const [agentFilter, setAgentFilter] = useState<RoutineAgentFilterValue>(null)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<RoutineEditorTarget>(null)
  const [deleting, setDeleting] = useState<Routine | null>(null)

  useEffect(() => {
    void loadRoutines()
  }, [loadRoutines])

  const activeScope = resolveRoutineScope(scope, projects)

  const filtered = useMemo(() => {
    const projectChoices =
      activeScope === 'all' ? [] : activeScope === 'global' ? [null] : [activeScope]
    return sortRoutines(
      filterRoutines(routines, {
        projects: projectChoices,
        agent: agentFilter,
        query,
      }),
    )
  }, [routines, activeScope, agentFilter, query])

  const defaultProjectForNew = typeof activeScope === 'number' ? activeScope : null
  const hasActiveFilters = activeScope !== 'all' || agentFilter !== null || query.trim() !== ''

  const clearFilters = () => {
    setScope('all')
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
        <span className="font-medium">{t.sidebar.routines}</span>
        <div className="min-w-2 flex-1" />

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0 [app-region:no-drag]"
                aria-label={t.routines.new}
                onClick={() => setEditor({ kind: 'new', projectId: defaultProjectForNew })}
                data-testid="new-routine-button"
              />
            }
          >
            <SquarePenIcon />
          </TooltipTrigger>
          <TooltipContent side="left">{t.routines.new}</TooltipContent>
        </Tooltip>
      </header>

      <div className="shrink-0 px-5 pt-0.5 pb-2.5">
        <RoutineFilterBar
          projects={projects}
          routines={routines}
          filteredCount={filtered.length}
          scope={activeScope}
          onScopeChange={setScope}
          agent={agentFilter}
          onAgentChange={setAgentFilter}
          query={query}
          onQueryChange={setQuery}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
        />
      </div>

      <div className="@container/deck min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-8">
        <div className="mx-auto w-full max-w-5xl">
          {!loaded ? null : filtered.length === 0 ? (
            <Empty className="py-20">
              <EmptyHeader>
                <EmptyTitle>{hasActiveFilters ? t.routines.noMatches : t.routines.none}</EmptyTitle>
              </EmptyHeader>
              <EmptyContent className="flex-row justify-center gap-2">
                {hasActiveFilters && (
                  <Button variant="ghost" size="sm" onClick={clearFilters}>
                    {t.routines.clearFilters}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditor({ kind: 'new', projectId: defaultProjectForNew })}
                >
                  <PlusIcon />
                  {t.routines.new}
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
                {t.routines.new}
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
