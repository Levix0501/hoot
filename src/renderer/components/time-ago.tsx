import { useSyncExternalStore } from 'react'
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
  const current = useSyncExternalStore(subscribe, () => now)
  return (
    <span
      className={cn('shrink-0 text-xs text-muted-foreground tabular-nums', className)}
      data-testid={testId}
    >
      {timeAgo(at, current)}
    </span>
  )
}
