import { useSyncExternalStore } from 'react'
import { dayOf } from '../lib/days'
import { timeAgo } from '../lib/time-ago'
import { cn } from '../lib/utils'

/** How often what the window says of how long ago is brought up to date, in milliseconds. */
const TICK_MS = 30_000

// One clock for all of them, which ticks while one shows.
let now = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (timer === undefined) {
    now = Date.now()
    timer = setInterval(() => {
      now = Date.now()
      for (const each of listeners) each()
    }, TICK_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    clearInterval(timer)
    timer = undefined
  }
}

/** The start of today (see `dayOf`), another within half a minute of midnight. */
export function useToday(): number {
  return useSyncExternalStore(subscribe, () => dayOf(Date.now()))
}

/** The time now, in milliseconds since the Unix epoch, brought up to date every half minute. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now)
}

/** How long ago `at` was (see `timeAgo`), small and grey, brought up to date every half minute. */
export function TimeAgo({
  at,
  className,
  testId,
}: {
  at: number
  className?: string
  testId?: string
}) {
  const current = useNow()
  return (
    <span
      className={cn('shrink-0 text-xs text-muted-foreground tabular-nums', className)}
      data-testid={testId}
    >
      {timeAgo(at, current)}
    </span>
  )
}
