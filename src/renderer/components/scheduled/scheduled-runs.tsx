import { HistoryIcon, UnavailableIcon } from '@hugeicons/core-free-icons'
import type { ScheduledRun, ScheduledTask } from '../../../shared/scheduled-tasks'
import { capitalized } from '../../lib/days'
import { useMessages } from '../../lib/messages'
import { whenText } from '../../lib/schedule-text'
import { sessionState, stateDescription, type SessionState } from '../../lib/session-state'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { openRun, useScheduledStore } from '../../store/scheduled-store'
import { Icon } from '../icon'
import { StateLight } from '../state-light'
import { useToday } from '../time-ago'
import { Button } from '../ui/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '../ui/empty'

/**
 * The light of a run's session while that is open in the window, with what it
 * says to screen readers, or that of one that could not start; `null` when
 * there is none to show, as its session is closed.
 */
function useRunLight(
  run: ScheduledRun | undefined,
): { state: SessionState; description: string } | null {
  const session = useAppStore((state) =>
    typeof run?.sessionId === 'string'
      ? state.sessions.find((candidate) => candidate.savedSessionId === run.sessionId)
      : undefined,
  )
  if (run?.outcome === 'failed') return { state: 'error', description: run.message ?? '' }
  if (session === undefined) return null
  const state = sessionState(session)
  return { state, description: stateDescription(state, session.exit) }
}

/** The light of a scheduled task on its card: that of its latest run, but for those left out. */
export function TaskLight({ task, className }: { task: ScheduledTask; className?: string }) {
  const running = useScheduledStore((state) => state.runningIds.includes(task.id))
  const light = useRunLight(task.runs.find(({ outcome }) => outcome !== 'skipped'))
  if (running) return <StateLight state="starting" className={className} />
  if (light === null) return null
  return (
    <span className={className}>
      <StateLight state={light.state} testId="scheduled-task-light" />
      <span className="sr-only">{light.description}</span>
    </span>
  )
}

/**
 * A run in the history of its task: when it ran, and under that why it did
 * not, or what to know of it; at its end the light of its session, hollow
 * once that is closed. A click opens the session, unless it is gone.
 */
function RunRow({ run }: { run: ScheduledRun }) {
  const t = useMessages()
  const today = useToday()
  const light = useRunLight(run)
  const { sessionId } = run
  const there = useAppStore(
    (state) =>
      state.savedSessions.some(({ id }) => id === sessionId) ||
      state.archivedSessions.some(({ id }) => id === sessionId),
  )
  const skipped = run.outcome === 'skipped'
  const note = skipped ? t.scheduled.skipped : run.message
  const look = 'flex w-full items-center gap-4 rounded-lg px-2 py-2.5 text-left text-sm'
  const content = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn(skipped && 'text-muted-foreground')}>
          {capitalized(whenText(run.at, today))}
        </span>
        {note !== null && (
          <span className="text-xs/4.5 wrap-anywhere text-muted-foreground">{note}</span>
        )}
      </span>
      {skipped ? (
        <Icon
          icon={UnavailableIcon}
          className="size-3 shrink-0 text-muted-foreground"
          aria-hidden
        />
      ) : (
        <StateLight state={light?.state ?? 'ended'} testId="scheduled-run-light" />
      )}
      {run.outcome === 'started' && (
        <span className="sr-only">{light?.description ?? t.sessions.ended}</span>
      )}
    </>
  )
  return (
    <li data-testid="scheduled-run" data-outcome={run.outcome}>
      {sessionId === null || !there ? (
        <div className={look}>{content}</div>
      ) : (
        <button
          type="button"
          className={cn(
            look,
            'cursor-default outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 dark:hover:bg-muted/50',
          )}
          onClick={() => void openRun(sessionId)}
          data-testid="scheduled-run-open"
        >
          {content}
        </button>
      )}
    </li>
  )
}

/** The latest runs of a scheduled task, last first, or before the first, what has it run now. */
export function RunHistory({ task }: { task: ScheduledTask }) {
  const t = useMessages()
  const running = useScheduledStore((state) => state.runningIds.includes(task.id))
  const runTask = useScheduledStore((state) => state.runTask)
  if (task.runs.length === 0) {
    return (
      <Empty className="py-10">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={HistoryIcon} />
          </EmptyMedia>
          <EmptyTitle>{t.scheduled.noRuns}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            disabled={running}
            onClick={() => void runTask(task.id)}
            data-testid="scheduled-task-first-run"
          >
            {t.scheduled.runNow}
          </Button>
        </EmptyContent>
      </Empty>
    )
  }
  return (
    // Their times are in line with the heading over them.
    <ul className="-mx-2 flex flex-col">
      {task.runs.map((run) => (
        <RunRow key={run.id} run={run} />
      ))}
    </ul>
  )
}
