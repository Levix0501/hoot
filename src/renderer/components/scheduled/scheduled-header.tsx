import {
  ArrowUpDownIcon,
  Cancel01Icon,
  ListFilterIcon,
  PlusSignIcon,
  SearchIcon,
} from '@hugeicons/core-free-icons'
import { useEffect, useEffectEvent, useState, type ReactNode, type RefObject } from 'react'
import {
  SCHEDULED_TASK_ORDERS,
  type ScheduledTaskFilter,
  type ScheduledTaskOrder,
} from '../../../shared/scheduled-tasks'
import { useMessages } from '../../lib/messages'
import { isTypingOrOverlayTarget } from '../../lib/shortcuts'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '../ui/input-group'
import { IconButton } from './icon-button'

/** What the page lists of the scheduled tasks, and in which order. */
export interface ScheduledListing extends ScheduledTaskFilter {
  order: ScheduledTaskOrder
}

/** The statuses the filter offers: every task, those that run by themselves, and those paused. */
const STATUSES = ['all', 'active', 'paused'] as const

/**
 * The search of the scheduled tasks: an icon until it is pressed, or `/` is,
 * and then a field in its place, until it is left empty or closed.
 */
function Search({
  query,
  onChange,
  onLeaveDown,
  fieldRef,
}: {
  query: string
  onChange(query: string): void
  /** The down arrow leaves the field for what it lists. */
  onLeaveDown(): void
  fieldRef: RefObject<HTMLInputElement | null>
}) {
  const t = useMessages()
  // Once it is closed from the keyboard, its icon takes that.
  const [state, setState] = useState<'open' | 'closed' | 'left'>(query === '' ? 'closed' : 'open')
  const close = () => {
    onChange('')
    setState('left')
  }

  const onSlash = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.defaultPrevented || isTypingOrOverlayTarget(event.target)) return
    event.preventDefault()
    setState('open')
    fieldRef.current?.focus()
    fieldRef.current?.select()
  })
  useEffect(() => {
    window.addEventListener('keydown', onSlash)
    return () => window.removeEventListener('keydown', onSlash)
  }, [])

  if (state !== 'open') {
    return (
      <IconButton
        label={t.scheduled.search}
        autoFocus={state === 'left'}
        onClick={() => setState('open')}
        data-testid="scheduled-search-open"
      >
        <Icon icon={SearchIcon} />
      </IconButton>
    )
  }
  return (
    <InputGroup className="mr-1 w-60 min-w-0 shrink" role="search">
      <InputGroupAddon>
        <Icon icon={SearchIcon} />
      </InputGroupAddon>
      <InputGroupInput
        ref={fieldRef}
        autoFocus
        value={query}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => {
          if (query === '') setState('closed')
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') {
            event.preventDefault()
            close()
          } else if (event.key === 'ArrowDown') {
            event.preventDefault()
            onLeaveDown()
          }
        }}
        placeholder={t.scheduled.search}
        aria-label={t.scheduled.search}
        spellCheck={false}
        autoComplete="off"
        data-testid="scheduled-search"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label={t.scheduled.clearSearch}
          // Before the field, left empty, closes by itself.
          onMouseDown={(event) => event.preventDefault()}
          onClick={close}
          data-testid="scheduled-search-close"
        >
          <Icon icon={Cancel01Icon} />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}

/** An icon that opens a menu of one choice, highlighted while `on`. */
function ChoiceMenu<Value extends string>({
  label,
  icon,
  on = false,
  value,
  options,
  onChange,
  testId,
}: {
  label: string
  icon: ReactNode
  on?: boolean
  value: Value
  options: readonly { value: Value; label: string }[]
  onChange(value: Value): void
  testId: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton
            label={label}
            className={on ? 'bg-muted text-foreground' : undefined}
            data-testid={testId}
            data-on={on || undefined}
          />
        }
      >
        {icon}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-36 [app-region:no-drag]">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(picked: unknown) => {
            const option = options.find((each) => each.value === picked)
            if (option !== undefined) onChange(option.value)
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              closeOnClick
              value={option.value}
              data-testid={`${testId}-${option.value}`}
            >
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The head of the Scheduled page: its name, and at its end the search of the
 * tasks, the filter by their status, their order, and what makes a new one.
 */
export function ScheduledHeader({
  listing,
  onChange,
  onNew,
  onLeaveSearchDown,
  searchRef,
}: {
  listing: ScheduledListing
  onChange(listing: ScheduledListing): void
  onNew(): void
  /** The down arrow leaves the search for the tasks. */
  onLeaveSearchDown(): void
  searchRef: RefObject<HTMLInputElement | null>
}) {
  const t = useMessages()
  const { status, query, order } = listing
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <h1 className="text-2xl font-semibold tracking-tight">{t.sidebar.scheduled}</h1>
      <div className="ml-auto flex min-w-0 items-center">
        <Search
          query={query}
          onChange={(typed) => onChange({ ...listing, query: typed })}
          onLeaveDown={onLeaveSearchDown}
          fieldRef={searchRef}
        />
        <ChoiceMenu
          label={t.scheduled.filter}
          icon={<Icon icon={ListFilterIcon} />}
          on={status !== null}
          value={status ?? 'all'}
          options={STATUSES.map((each) => ({ value: each, label: t.scheduled.filters[each] }))}
          onChange={(picked) => onChange({ ...listing, status: picked === 'all' ? null : picked })}
          testId="scheduled-filter"
        />
        <ChoiceMenu
          label={t.scheduled.sort}
          icon={<Icon icon={ArrowUpDownIcon} />}
          value={order}
          options={SCHEDULED_TASK_ORDERS.map((each) => ({
            value: each,
            label: each === 'name' ? t.common.name : t.scheduled.byNextRun,
          }))}
          onChange={(picked) => onChange({ ...listing, order: picked })}
          testId="scheduled-sort"
        />
        <Button className="ml-2 min-w-0 shrink" onClick={onNew} data-testid="new-scheduled-task">
          <Icon icon={PlusSignIcon} data-icon="inline-start" />
          <span className="truncate">{t.scheduled.new}</span>
        </Button>
      </div>
    </header>
  )
}
