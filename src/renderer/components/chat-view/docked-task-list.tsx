import { ArrowUp01Icon, ListTodoIcon, MinusSignIcon } from '@hugeicons/core-free-icons'
import { useEffect, useRef, useState } from 'react'
import type { Todo } from '../../../shared/chat-view'
import type { LiveTaskList } from '../../lib/live-tasks'
import { useMessages } from '../../lib/messages'
import { onOneLine } from '../../lib/plain-markdown'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { useArrival } from './arrivals'
import { CARD_FRAME, UNFOLDS } from './card'
import { KEEPS_KEYBOARD } from './message-dock'
import { ProseLine, TaskBox } from './prose'

/** How many to-dos before the one being done show with it, as the card opens. */
const BEFORE_NOW = 2

/** The most segments the progress bar shows; beyond that it becomes one bar, so none shrinks to a hairline. */
const MOST_SEGMENTS = 30

/** Whether each session's task card is open, for as long as the window is; `false` until the user opens it. */
const opened = new Map<string, boolean>()

/** What a task's text is shown in, by how it stands. */
const STATUS_TEXT: Readonly<Record<Todo['status'], string>> = {
  now: 'font-medium text-foreground',
  done: 'text-foreground/50 [&_:is(a,[role=link],strong)]:text-inherit',
  open: 'text-muted-foreground',
  dropped: 'text-muted-foreground/55 line-through [&_:is(a,[role=link],strong)]:text-inherit',
}

/** A segment's color, by how its task stands and whether all of them are done. */
function segmentColor(status: Todo['status'], allDone: boolean): string {
  if (status === 'done') return allDone ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-foreground/55'
  if (status === 'now') return 'bg-foreground animate-pulse motion-reduce:animate-none'
  return 'bg-foreground/12'
}

/**
 * The agent's checklist, docked over the message box: what it is at, how many
 * are done and how far along the segmented bar says, with the whole list
 * unfolded under them by a click. Each session's card stays open or closed as
 * the user left it.
 */
export function DockedTaskList({ sessionId, tasks }: { sessionId: string; tasks: LiveTaskList }) {
  const { chatView } = useMessages()
  const [remembered, setRemembered] = useState(() => ({
    sessionId,
    open: opened.get(sessionId) ?? false,
  }))
  const open =
    remembered.sessionId === sessionId ? remembered.open : (opened.get(sessionId) ?? false)
  if (remembered.sessionId !== sessionId) {
    setRemembered({ sessionId, open })
  }
  const setOpen = (next: boolean) => {
    opened.set(sessionId, next)
    setRemembered({ sessionId, open: next })
  }
  const { todos, active, done, total, allDone, current } = tasks
  const summary = current !== null ? onOneLine(current.text) : chatView.tasks.allDone
  /** The index of the step being done, which the open list follows as it moves on. */
  const nowIndex = todos.findIndex(({ status }) => status === 'now')
  const list = useRef<HTMLDivElement>(null)
  /** The step last followed while the card was open, by its session. */
  const followed = useRef<{ sessionId: string; index: number } | null>(null)
  useEffect(() => {
    if (!open) {
      followed.current = null
      return
    }
    if (nowIndex === -1) return
    const before = followed.current
    followed.current = { sessionId, index: nowIndex }
    if (before === null || before.sessionId !== sessionId || nowIndex === before.index) return
    const box = list.current
    const row = box?.querySelector<HTMLElement>('li[aria-current="step"]')
    if (box == null || row == null || box.scrollHeight <= box.clientHeight) return
    row.scrollIntoView?.({ block: 'nearest' })
  }, [sessionId, open, nowIndex])
  /** How many to-dos before the one being done the list opens at. */
  const first = nowIndex - BEFORE_NOW
  return (
    <Collapsible
      ref={useArrival('task-list')}
      open={open}
      onOpenChange={setOpen}
      className={cn(CARD_FRAME, 'mb-2 rounded-xl')}
      data-chat-tasks=""
      data-testid="chat-live-tasks"
      data-state={allDone ? 'done' : 'active'}
    >
      <CollapsibleTrigger
        type="button"
        className={cn(
          'group flex w-full cursor-pointer flex-col gap-1.5 px-3 py-2 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
          open ? 'rounded-t-xl' : 'rounded-xl',
        )}
        {...KEEPS_KEYBOARD}
        aria-label={open ? chatView.tasks.collapse : chatView.tasks.expand}
        aria-description={`${chatView.tasks.progress(done, total)}. ${summary}`}
        data-testid="chat-live-tasks-toggle"
      >
        <span className="flex w-full min-w-0 items-center gap-2 text-[0.8125rem]">
          <Icon
            icon={ListTodoIcon}
            className={cn(
              'size-3.5 shrink-0',
              allDone ? TEXT_COLORS.emerald : 'text-muted-foreground',
            )}
          />
          <span className="shrink-0 text-xs font-medium text-muted-foreground">
            {chatView.tasks.title}
          </span>
          <span className="shrink-0 text-border" aria-hidden>
            ·
          </span>
          <span
            className={cn(
              'min-w-0 flex-1 truncate',
              current !== null ? 'text-foreground' : 'text-muted-foreground',
            )}
            data-testid="chat-live-tasks-current"
          >
            {summary}
          </span>
          <span
            className={cn(
              'shrink-0 text-xs tabular-nums',
              allDone ? cn(TEXT_COLORS.emerald, 'font-medium') : 'text-muted-foreground',
            )}
            aria-label={chatView.tasks.progress(done, total)}
            data-testid="chat-live-tasks-count"
          >
            {`${done}/${total}`}
          </span>
          <Icon
            icon={ArrowUp01Icon}
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-[rotate] duration-200 motion-reduce:transition-none',
              open && 'rotate-180',
            )}
          />
        </span>
        {active.length <= MOST_SEGMENTS ? (
          <span
            className="flex h-[2.5px] w-full gap-[3px]"
            aria-hidden="true"
            data-testid="chat-live-tasks-bar"
          >
            {active.map((todo, index) => (
              <span
                key={index}
                className={cn('h-full flex-1 rounded-full', segmentColor(todo.status, allDone))}
                data-status={todo.status}
              />
            ))}
          </span>
        ) : (
          <span
            className="block h-[2.5px] w-full overflow-hidden rounded-full bg-foreground/12"
            aria-hidden="true"
            data-testid="chat-live-tasks-bar"
          >
            <span
              className={cn(
                'block h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none',
                allDone ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-foreground/55',
              )}
              style={{ width: `${(done / total) * 100}%` }}
            />
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className={UNFOLDS}>
        <div className="border-t">
          <div
            ref={list}
            className="max-h-40 overflow-y-auto px-3 py-2 scrollbar-pr-2"
            data-testid="chat-live-tasks-list"
          >
            <ul aria-label={chatView.tasks.title} className="space-y-1.5">
              {todos.map(({ text, status }, index) => (
                <li
                  key={index}
                  className={cn(
                    'flex items-start gap-2.5',
                    first > 0 && index === first && '[scroll-initial-target:nearest]',
                  )}
                  data-status={status}
                  aria-current={status === 'now' ? 'step' : undefined}
                >
                  {status === 'dropped' ? (
                    <span
                      className="mt-[calc(0.22*var(--content-rem))] flex size-[calc(0.9375*var(--content-rem))] shrink-0 items-center justify-center rounded-[calc(0.25*var(--content-rem))] border border-foreground/15 text-muted-foreground/60"
                      aria-hidden
                    >
                      <Icon
                        icon={MinusSignIcon}
                        className="size-[calc(0.625*var(--content-rem))]"
                      />
                    </span>
                  ) : (
                    // The prose list's negative margin makes room for its bullet; here the gap does.
                    <TaskBox
                      checked={status === 'now' ? 'mixed' : status === 'done'}
                      className="m-0! mt-[calc(0.22*var(--content-rem))]! shrink-0"
                    />
                  )}
                  <span className="sr-only">{chatView.tasks.status[status]}: </span>
                  <span
                    className={cn('chat-prose tool-prose min-w-0 flex-1', STATUS_TEXT[status])}
                    data-user-text=""
                  >
                    <ProseLine text={text} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
