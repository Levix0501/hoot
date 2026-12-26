import type { ScheduledTask } from '../../shared/scheduled-tasks'
import type { ScheduledTaskStore } from './scheduled-task-store'

const MINUTE_MS = 60_000

/**
 * Runs the scheduled tasks on their schedules while Hoot runs: as each minute
 * begins, those that came due since it last looked, one after another. Of the
 * times a task missed while Hoot did not run, or while the computer slept, it
 * catches up on the last alone (see `dueRunTime`).
 */
export class Scheduler {
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopped = false

  constructor(
    private readonly options: {
      tasks: Pick<ScheduledTaskStore, 'due' | 'follow'>
      /** Settles once runs can start, with the sessions and the agents there are known. */
      ready: Promise<unknown>
      /** Called each time it has looked, every minute. */
      looked?: () => void
      /** The clock, in milliseconds since the Unix epoch. */
      now?: () => number
    },
  ) {}

  /** Has `run` run the tasks from now on, each as it comes due; it is not to throw. */
  start(run: (task: ScheduledTask) => Promise<void>): void {
    this.options.ready.then(
      () => this.look(run),
      (error: unknown) => console.error('Could not start the scheduled tasks:', error),
    )
  }

  /** Runs no more tasks, as Hoot quits. */
  stop(): void {
    this.stopped = true
    clearTimeout(this.timer)
  }

  private async look(run: (task: ScheduledTask) => Promise<void>): Promise<void> {
    try {
      // Each as it is now: the user may have changed the next as one started.
      while (!this.stopped) {
        const [task] = this.options.tasks.due()
        if (task === undefined) break
        // Before it runs: a run that brings Hoot down is not tried again and again.
        this.options.tasks.follow(task.id)
        await run(task)
      }
    } catch (error) {
      console.error('Could not run the scheduled tasks:', error)
    }
    if (this.stopped) return
    this.options.looked?.()
    const now = (this.options.now ?? Date.now)()
    this.timer = setTimeout(() => void this.look(run), MINUTE_MS - (now % MINUTE_MS))
  }
}
