import { SearchIcon, XIcon } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'
import { useMessages } from '../../lib/messages'
import { isTypingOrOverlayTarget } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { Kbd } from '../ui/kbd'
import { Separator } from '../ui/separator'
import { RoutineAgentFilter } from './routine-pickers'

export type RoutineAgentFilterValue = string | 'default' | null

export interface RoutineFilterBarProps {
  /** How many routines there are, and how many the filters leave. */
  count: number
  filteredCount: number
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

/**
 * Unified search-first command bar for the Routines page: aligns with the card
 * deck below and houses search, Agent filtering, and one-click filter reset
 * in a single cohesive bar.
 */
export function RoutineFilterBar({
  count,
  filteredCount,
  agent,
  onAgentChange,
  query,
  onQueryChange,
  hasActiveFilters,
  onClearFilters,
}: RoutineFilterBarProps) {
  const t = useMessages()
  const inputRef = useRef<HTMLInputElement>(null)
  useSearchFocusShortcut(inputRef)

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
            placeholder={t.routines.searchPlaceholder}
            aria-label={t.routines.search}
            className="h-full min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            data-testid="routines-search-input"
          />
          {query !== '' ? (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t.routines.clearSearch}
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
                {filteredCount}/{count}
              </span>
              <Button
                variant="ghost"
                size="xs"
                onClick={onClearFilters}
                className="h-7 rounded-lg px-2 text-xs font-normal text-muted-foreground hover:text-foreground"
                data-testid="routines-clear-filters"
              >
                {t.routines.clear}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
