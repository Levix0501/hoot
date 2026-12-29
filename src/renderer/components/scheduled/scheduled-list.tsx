import { Clock01Icon } from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react'
import { parseRemoteId } from '../../../shared/remote'
import {
  filterScheduledTasks,
  sortScheduledTasks,
  type ScheduledTask,
} from '../../../shared/scheduled-tasks'
import { useMessages } from '../../lib/messages'
import { useScheduledStore } from '../../store/scheduled-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '../ui/empty'
import { Switch } from '../ui/switch'
import { ScheduledCard } from './scheduled-card'
import { ScheduledHeader, type ScheduledListing } from './scheduled-header'

/** Whether this computer stays awake for its scheduled tasks, which a switch turns on and off. */
function KeepAwakeSwitch() {
  const t = useMessages()
  const keepAwake = useScheduledStore((state) => state.keepAwake)
  const setKeepAwake = useScheduledStore((state) => state.setKeepAwake)
  if (keepAwake === null) return null
  return (
    <label className="mt-6 flex w-fit cursor-pointer items-center gap-2.5 text-[0.8125rem] text-muted-foreground">
      <Switch
        size="sm"
        checked={keepAwake}
        onCheckedChange={setKeepAwake}
        data-testid="scheduled-keep-awake"
      />
      {t.scheduled.keepAwake}
    </label>
  )
}

/** What each card of `list` has that takes the keyboard. */
const cardsOf = (list: HTMLElement | null): HTMLElement[] => [
  ...(list?.querySelectorAll<HTMLElement>('[data-card]') ?? []),
]

/** Moves the keyboard to a card, all of which comes into view. */
function focusCard(card: HTMLElement | undefined): void {
  card?.focus({ preventScroll: true })
  card?.closest('li')?.scrollIntoView({ block: 'nearest' })
}

/**
 * The scheduled tasks, each on a card (see `ScheduledCard`), under what
 * searches, filters and sorts them, and what makes a new one; and under them,
 * where any is this computer's, whether it stays awake for its own. The up
 * and down arrows go from card to card, and up from the first one, as Escape
 * does from any, back to the search.
 */
export function ScheduledList({
  tasks,
  listing,
  onList,
  returnedId,
  onNew,
  onOpen,
  onEdit,
  onDelete,
}: {
  tasks: readonly ScheduledTask[]
  listing: ScheduledListing
  onList(listing: ScheduledListing): void
  /** The task whose own page the list comes back from, by its id, where the keyboard goes on. */
  returnedId: number | null
  onNew(): void
  onOpen(task: ScheduledTask): void
  onEdit(task: ScheduledTask): void
  onDelete(task: ScheduledTask): void
}) {
  const t = useMessages()
  const loaded = useScheduledStore((state) => state.loaded)
  const listed = useMemo(
    () => sortScheduledTasks(filterScheduledTasks(tasks, listing), listing.order),
    [tasks, listing],
  )
  const hidden = tasks.length - listed.length
  const clear = () => onList({ ...listing, status: null, query: '' })

  const search = useRef<HTMLInputElement>(null)
  const grid = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (returnedId === null) return
    focusCard(cardsOf(grid.current)[listed.findIndex(({ id }) => id === returnedId)])
    // Only as the list comes back.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    const cards = cardsOf(event.currentTarget)
    const index = cards.indexOf(event.target as HTMLElement)
    if (index === -1) return
    if (event.key === 'ArrowDown') focusCard(cards[index + 1])
    else if (event.key === 'ArrowUp' && index > 0) focusCard(cards[index - 1])
    else if (event.key === 'ArrowUp' || event.key === 'Escape') search.current?.focus()
    else return
    event.preventDefault()
  }

  return (
    <div className="@container/deck min-h-0 flex-1 overflow-y-auto pl-6 scrollbar-pr-6 fade-y-5">
      <div className="mx-auto w-full max-w-5xl pt-1 pb-5">
        <ScheduledHeader
          listing={listing}
          onChange={onList}
          onNew={onNew}
          onLeaveSearchDown={() => focusCard(cardsOf(grid.current)[0])}
          searchRef={search}
        />
        {!loaded ? null : tasks.length === 0 ? (
          <Empty className="py-24">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon icon={Clock01Icon} />
              </EmptyMedia>
              <EmptyTitle>{t.scheduled.none}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={onNew} data-testid="first-scheduled-task">
                {t.scheduled.new}
              </Button>
            </EmptyContent>
          </Empty>
        ) : listed.length === 0 ? (
          <Empty className="py-24">
            <EmptyHeader>
              <EmptyTitle>{t.scheduled.noMatches}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={clear} data-testid="scheduled-clear">
                {t.scheduled.clearFilters}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            {hidden > 0 && (
              <div className="mt-3 -mb-2 flex items-center gap-1 text-xs text-muted-foreground">
                <span data-testid="scheduled-hidden">{t.scheduled.hidden(hidden)}</span>
                <Button variant="ghost" size="xs" onClick={clear} data-testid="scheduled-clear">
                  {t.scheduled.clearFilters}
                </Button>
              </div>
            )}
            <ul
              ref={grid}
              onKeyDown={onKeyDown}
              className="mt-5 grid auto-rows-fr grid-cols-1 gap-3 @2xl/deck:grid-cols-2"
            >
              {listed.map((task) => (
                <ScheduledCard
                  key={task.id}
                  task={task}
                  onOpen={() => onOpen(task)}
                  onEdit={() => onEdit(task)}
                  onDelete={() => onDelete(task)}
                />
              ))}
            </ul>
            {tasks.some(({ id }) => parseRemoteId(id) === null) && <KeepAwakeSwitch />}
          </>
        )}
      </div>
    </div>
  )
}
