import { FolderIcon, GlobeIcon, LayersIcon, SearchIcon, XIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, type ComponentProps, type RefObject } from 'react'
import type { Project } from '../../../shared/ipc'
import type { Routine } from '../../../shared/routines'
import { isTypingOrOverlayTarget } from '../../lib/issue-shortcuts'
import {
  buildRoutineScopeOptions,
  routineScopeKey,
  type RoutineScope,
  type RoutineScopeKind,
  type RoutineScopeOption,
} from '../../lib/routine-scopes'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '../ui/combobox'
import { Kbd } from '../ui/kbd'
import { Separator } from '../ui/separator'
import { RoutineAgentFilter } from './routine-pickers'

export type RoutineAgentFilterValue = string | 'default' | null

export interface RoutineFilterBarProps {
  /** The projects of every computer, as the scopes name them. */
  projects: readonly Pick<Project, 'id' | 'name'>[]
  routines: readonly Routine[]
  filteredCount: number
  scope: RoutineScope
  onScopeChange(scope: RoutineScope): void
  agent: RoutineAgentFilterValue
  onAgentChange(agent: RoutineAgentFilterValue): void
  query: string
  onQueryChange(query: string): void
  hasActiveFilters: boolean
  onClearFilters(): void
}

/** Focuses the search input when `/` is pressed outside editable fields and overlays. */
function useSearchFocusShortcut(inputRef: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.defaultPrevented || isTypingOrOverlayTarget(event.target)) return
      event.preventDefault()
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [inputRef])
}

function RoutineScopeIcon({ kind, className }: { kind: RoutineScopeKind; className?: string }) {
  const Icon = kind === 'project' ? FolderIcon : kind === 'global' ? GlobeIcon : LayersIcon
  return <Icon aria-hidden className={cn('size-3.5 shrink-0', className)} />
}

/** Searchable Combobox for filtering routines by scope (`All scopes`, a project, or `Global`). */
export function RoutineScopeCombobox({
  options,
  value,
  onChange,
  allLabel = 'All scopes',
  showCount = false,
  variant = 'ghost',
  size = 'sm',
  align = 'end',
  className,
}: {
  options: readonly RoutineScopeOption[]
  value: RoutineScope
  onChange(scope: RoutineScope): void
  allLabel?: string
  showCount?: boolean
  variant?: ComponentProps<typeof Button>['variant']
  size?: ComponentProps<typeof Button>['size']
  align?: 'start' | 'end'
  className?: string
}) {
  const selected = options.find((option) => option.value === value) ?? null
  const displayLabel = selected ? (selected.kind === 'all' ? allLabel : selected.label) : allLabel

  return (
    <Combobox
      items={options as RoutineScopeOption[]}
      value={selected}
      onValueChange={(next: RoutineScopeOption | null) => {
        if (next !== null && next.value !== value) onChange(next.value)
      }}
      isItemEqualToValue={(item: RoutineScopeOption, other: RoutineScopeOption) =>
        item.value === other.value
      }
      itemToStringLabel={(option: RoutineScopeOption) =>
        option.kind === 'all' ? allLabel : option.label
      }
      autoHighlight
    >
      <ComboboxTrigger
        render={
          <Button
            variant={variant}
            size={size}
            className={cn(
              'shrink-0 font-normal [&>svg:last-child]:size-3.5 [&>svg:last-child]:opacity-60',
              className,
            )}
            data-testid="routines-scope-filter"
          />
        }
      >
        {selected && (
          <RoutineScopeIcon
            kind={selected.kind}
            className={selected.kind === 'all' ? 'text-muted-foreground' : 'opacity-80'}
          />
        )}
        <span className="max-w-36 truncate">{displayLabel}</span>
        {showCount && selected && selected.kind !== 'all' && selected.count > 0 && (
          <span className="text-[11px] opacity-60 tabular-nums">{selected.count}</span>
        )}
      </ComboboxTrigger>
      <ComboboxContent align={align} className="w-56 [app-region:no-drag]">
        <ComboboxInput
          showTrigger={false}
          placeholder="Filter scopes…"
          aria-label="Routine scopes"
        />
        <ComboboxEmpty>No matching scopes.</ComboboxEmpty>
        <ComboboxList>
          {(option: RoutineScopeOption) => (
            <ComboboxItem
              key={routineScopeKey(option.value)}
              value={option}
              data-testid={
                option.kind === 'all'
                  ? 'routine-scope-option-all'
                  : option.kind === 'global'
                    ? 'routine-scope-option-global'
                    : `routine-scope-option-project-${option.value}`
              }
            >
              <RoutineScopeIcon kind={option.kind} className="size-4 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">
                {option.kind === 'all' ? allLabel : option.label}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">{option.count}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/**
 * Unified search-first command bar for the Routines page: aligns with the card
 * deck below and houses search, searchable Scope selection, Agent filtering,
 * and one-click filter reset in a single cohesive bar.
 */
export function RoutineFilterBar({
  projects,
  routines,
  filteredCount,
  scope,
  onScopeChange,
  agent,
  onAgentChange,
  query,
  onQueryChange,
  hasActiveFilters,
  onClearFilters,
}: RoutineFilterBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  useSearchFocusShortcut(inputRef)

  const scopeOptions = useMemo(
    () => buildRoutineScopeOptions(projects, routines),
    [projects, routines],
  )

  return (
    <div className="mx-auto w-full max-w-5xl" data-testid="routines-filter-bar">
      <div className="group/command flex h-10 w-full items-center rounded-xl border border-input bg-card/60 transition-colors has-[>div>input:focus]:border-ring has-[>div>input:focus]:ring-2 has-[>div>input:focus]:ring-ring/40 dark:bg-input/20">
        <div
          className="flex h-full min-w-0 flex-1 cursor-text items-center gap-2 pr-2 pl-3"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('button')) return
            inputRef.current?.focus()
          }}
        >
          <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              if (query !== '') {
                onQueryChange('')
              } else {
                event.currentTarget.blur()
              }
            }}
            placeholder="Search routines by name or prompt…"
            aria-label="Search routines"
            className="h-full min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            data-testid="routines-search-input"
          />
          {query !== '' ? (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Clear search"
              onClick={() => {
                onQueryChange('')
                inputRef.current?.focus()
              }}
              className="size-5 rounded-md text-muted-foreground hover:text-foreground"
            >
              <XIcon className="size-3" />
            </Button>
          ) : (
            <Kbd className="h-4.5 min-w-4.5 text-[10px] opacity-55 transition-opacity group-has-[>div>input:focus]/command:opacity-0">
              /
            </Kbd>
          )}
        </div>

        <Separator orientation="vertical" className="my-2.5 bg-border/80" />

        <RoutineScopeCombobox
          options={scopeOptions}
          value={scope}
          onChange={onScopeChange}
          allLabel="All scopes"
          showCount
          variant="ghost"
          size="sm"
          align="end"
          className={cn(
            'mx-1 h-7.5 rounded-lg px-2 text-xs',
            scope === 'all'
              ? 'text-muted-foreground hover:text-foreground'
              : 'bg-muted/85 font-medium text-foreground',
          )}
        />

        <Separator orientation="vertical" className="my-2.5 bg-border/80" />

        <RoutineAgentFilter
          value={agent}
          onChange={onAgentChange}
          variant="ghost"
          size="sm"
          align="end"
          showLeadingIcon
          className={cn(
            'mx-1 h-7.5 rounded-lg px-2 text-xs',
            agent === null
              ? 'text-muted-foreground hover:text-foreground'
              : 'bg-muted/85 font-medium text-foreground',
          )}
        />

        {hasActiveFilters && (
          <>
            <Separator orientation="vertical" className="my-2.5 bg-border/80" />
            <div className="flex shrink-0 items-center gap-1 pr-1.5 pl-2">
              <span className="hidden text-[11px] text-muted-foreground tabular-nums sm:inline">
                {filteredCount}/{routines.length}
              </span>
              <Button
                variant="ghost"
                size="xs"
                onClick={onClearFilters}
                className="h-7 rounded-lg px-2 text-xs font-normal text-muted-foreground hover:text-foreground"
                data-testid="routines-clear-filters"
              >
                Clear
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
