import {
  ArrowLeft01Icon,
  Delete02Icon,
  Edit03Icon,
  PlayIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { useEffect, useState, type ReactNode } from 'react'
import {
  promptPreview,
  scheduledTaskStatus,
  type ScheduledTask,
} from '../../../shared/scheduled-tasks'
import { useMessages } from '../../lib/messages'
import { scheduleText, whenText } from '../../lib/schedule-text'
import { useScheduledStore } from '../../store/scheduled-store'
import { Icon } from '../icon'
import { ProjectOptionIcon } from '../issues/property-picker'
import { useToday } from '../time-ago'
import { Button } from '../ui/button'
import { Spinner } from '../ui/spinner'
import { Switch } from '../ui/switch'
import { IconButton } from './icon-button'
import { PLACE_ICONS, TaskAgentTag, useTaskProject } from './scheduled-pickers'
import { RunHistory } from './scheduled-runs'
import type { ScheduledTaskField } from './scheduled-task-dialogs'

/** How long the button that runs a task shows that the run started, in milliseconds. */
const STARTED_MS = 1_500

/** Runs a task now: its icon turns while the run starts, and is a check for a moment once it did. */
function RunButton({ task }: { task: ScheduledTask }) {
  const t = useMessages()
  const running = useScheduledStore((state) => state.runningIds.includes(task.id))
  const runTask = useScheduledStore((state) => state.runTask)
  const [started, setStarted] = useState(false)
  useEffect(() => {
    if (!started) return
    const timer = setTimeout(() => setStarted(false), STARTED_MS)
    return () => clearTimeout(timer)
  }, [started])
  return (
    <IconButton
      label={t.scheduled.runNow}
      disabled={running}
      onClick={() => {
        setStarted(false)
        void runTask(task.id).then(setStarted)
      }}
      data-testid="scheduled-task-run"
    >
      {running ? <Spinner /> : <Icon icon={started ? Tick02Icon : PlayIcon} />}
    </IconButton>
  )
}

/** Turns a task's schedule on and off, after the word for how it is. */
function ScheduleSwitch({ task }: { task: ScheduledTask }) {
  const t = useMessages()
  const updateTask = useScheduledStore((state) => state.updateTask)
  return (
    <label className="ml-2 flex cursor-pointer items-center gap-2 text-sm">
      {task.paused ? t.scheduled.paused : t.scheduled.active}
      <Switch
        checked={!task.paused}
        onCheckedChange={(on) => void updateTask(task.id, { paused: !on })}
        data-testid="scheduled-task-switch"
      />
    </label>
  )
}

/** Something a task goes by, under its name; `onEdit` opens the form on it. */
function Section({
  title,
  onEdit,
  testId,
  children,
}: {
  title: string
  onEdit?: () => void
  testId?: string
  children: ReactNode
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2.5 pb-4 last:pb-0">
      <h2 className="text-sm font-semibold">{title}</h2>
      {onEdit === undefined ? (
        children
      ) : (
        <button
          type="button"
          onClick={onEdit}
          className="group/edit -mx-2 -my-1.5 flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 dark:hover:bg-muted/50"
          data-testid={testId}
        >
          <span className="min-w-0 flex-1">{children}</span>
          <Icon
            icon={Edit03Icon}
            aria-hidden
            className="mt-0.5 size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100"
          />
        </button>
      )}
    </section>
  )
}

/** A line of a section, with its icon. */
function Line({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm">
      {icon}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  )
}

/** The project a task runs in, and whether in its own folder or in a worktree. */
function TaskPlace({ task }: { task: ScheduledTask }) {
  const t = useMessages()
  const { project, name } = useTaskProject(task)
  return (
    <>
      <Line icon={<ProjectOptionIcon value={project?.id ?? null} />}>
        <span data-user-text={name === t.common.noProject ? undefined : ''}>{name}</span>
      </Line>
      {project !== undefined && (
        <Line
          icon={
            <Icon
              icon={PLACE_ICONS[task.target]}
              className="size-4 shrink-0 text-muted-foreground"
            />
          }
        >
          {t.scheduled[task.target]}
        </Line>
      )}
    </>
  )
}

/**
 * A scheduled task's own page: its name, with what can be done with it and
 * whether it runs on its schedule, and when next; then its latest runs, and
 * beside them, or over them where there is little room, what it goes by.
 * `onBack` goes back to the list, and `onEdit` opens the form.
 */
export function ScheduledTaskPage({
  task,
  onBack,
  onEdit,
  onDelete,
}: {
  task: ScheduledTask
  onBack(): void
  onEdit(field: ScheduledTaskField): void
  onDelete(): void
}) {
  const t = useMessages()
  const today = useToday()
  const manual = scheduledTaskStatus(task) === 'manual'
  return (
    <article
      className="@container/task min-h-0 flex-1 overflow-y-auto pl-6 scrollbar-pr-6 fade-y-3"
      aria-label={task.name}
      data-testid="scheduled-task"
      data-task-id={task.id}
    >
      <div className="mx-auto w-full max-w-5xl pb-9">
        <Button
          variant="ghost"
          size="sm"
          // Its icon is in line with the name under it.
          className="-ml-2 text-muted-foreground"
          // Where the card that led here had the keyboard, which is gone.
          autoFocus
          onClick={onBack}
          data-testid="scheduled-task-back"
        >
          <Icon icon={ArrowLeft01Icon} />
          {t.sidebar.scheduled}
        </Button>
        <header className="mt-4 border-b pb-6">
          <div className="flex items-start gap-4 @max-md/task:flex-col @max-md/task:gap-2">
            <h1
              className="min-w-0 text-2xl font-semibold tracking-tight wrap-anywhere"
              data-user-text=""
              data-testid="scheduled-task-name"
            >
              {task.name}
            </h1>
            <div className="ml-auto flex h-8 shrink-0 items-center gap-1">
              <IconButton
                label={t.scheduled.editMenu}
                onClick={() => onEdit('name')}
                data-testid="scheduled-task-edit"
              >
                <Icon icon={Edit03Icon} />
              </IconButton>
              <IconButton
                label={t.common.delete}
                onClick={onDelete}
                data-testid="scheduled-task-delete"
              >
                <Icon icon={Delete02Icon} />
              </IconButton>
              <RunButton task={task} />
              {!manual && <ScheduleSwitch task={task} />}
            </div>
          </div>
          {!manual && (
            // As high while it is paused.
            <p
              className="mt-2 min-h-5 text-sm text-muted-foreground"
              data-testid="scheduled-task-next-run"
            >
              {task.nextRunAt !== null && t.scheduled.nextRun(whenText(task.nextRunAt, today))}
            </p>
          )}
        </header>
        <div className="mt-6 grid grid-cols-1 gap-8 @3xl/task:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @3xl/task:gap-12">
          <section className="min-w-0" data-testid="scheduled-task-history">
            <h2 className="mb-1.5 text-sm font-semibold">{t.scheduled.history}</h2>
            <RunHistory task={task} />
          </section>
          <div className="flex min-w-0 flex-col gap-4 divide-y @max-3xl/task:order-first @max-3xl/task:border-b @max-3xl/task:pb-6">
            <Section
              title={t.scheduled.instructions}
              onEdit={() => onEdit('instructions')}
              testId="scheduled-task-instructions"
            >
              <span
                className="line-clamp-4 wrap-anywhere whitespace-pre-line text-muted-foreground"
                data-user-text=""
              >
                {promptPreview(task.prompt)}
              </span>
            </Section>
            <Section title={t.common.project}>
              <TaskPlace task={task} />
            </Section>
            <Section
              title={t.scheduled.frequency}
              onEdit={() => onEdit('schedule')}
              testId="scheduled-task-schedule"
            >
              {scheduleText(task.schedule)}
            </Section>
            <Section title={t.common.agent}>
              <TaskAgentTag taskId={task.id} agentId={task.agentId} marked className="text-sm" />
            </Section>
          </div>
        </div>
      </div>
    </article>
  )
}
