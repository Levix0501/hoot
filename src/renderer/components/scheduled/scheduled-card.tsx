import {
  Delete02Icon,
  Edit03Icon,
  EllipsisIcon,
  PauseCircleIcon,
  PlayCircleIcon,
  PlayIcon,
} from '@hugeicons/core-free-icons'
import {
  promptPreview,
  scheduledTaskStatus,
  type ScheduledTask,
} from '../../../shared/scheduled-tasks'
import { useMessages } from '../../lib/messages'
import { scheduleText } from '../../lib/schedule-text'
import { useScheduledStore } from '../../store/scheduled-store'
import { Icon } from '../icon'
import { ProjectOptionIcon } from '../issues/property-picker'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from '../menu-parts'
import { Button } from '../ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '../ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { TaskAgentTag, useTaskProject } from './scheduled-pickers'
import { TaskLight } from './scheduled-runs'

/** What a scheduled task's card can do with it, besides showing its page. */
interface CardActions {
  onEdit(): void
  onDelete(): void
}

/** What the menus of a scheduled task's card list: that of its button, and its context menu. */
function CardMenuEntries({
  components: { Item, Separator },
  task,
  onEdit,
  onDelete,
}: CardActions & { components: MenuParts; task: ScheduledTask }) {
  const t = useMessages()
  const updateTask = useScheduledStore((state) => state.updateTask)
  const runTask = useScheduledStore((state) => state.runTask)
  const running = useScheduledStore((state) => state.runningIds.includes(task.id))
  return (
    <>
      <Item
        disabled={running}
        onClick={() => void runTask(task.id)}
        data-testid="scheduled-task-menu-run"
      >
        <Icon icon={PlayIcon} />
        {t.scheduled.runNow}
      </Item>
      {scheduledTaskStatus(task) !== 'manual' && (
        <Item
          onClick={() => void updateTask(task.id, { paused: !task.paused })}
          data-testid="scheduled-task-menu-pause"
        >
          <Icon icon={task.paused ? PlayCircleIcon : PauseCircleIcon} />
          {task.paused ? t.scheduled.resume : t.scheduled.pause}
        </Item>
      )}
      <Item onClick={onEdit} data-testid="scheduled-task-menu-edit">
        <Icon icon={Edit03Icon} />
        {t.scheduled.editMenu}
      </Item>
      <Separator />
      <Item variant="destructive" onClick={onDelete} data-testid="scheduled-task-menu-delete">
        <Icon icon={Delete02Icon} />
        {t.scheduled.deleteMenu}
      </Item>
    </>
  )
}

/** The project a scheduled task runs in, by its icon and its name. */
function CardProject({ task }: { task: ScheduledTask }) {
  const t = useMessages()
  const { project, name } = useTaskProject(task)
  return (
    <div
      className="mb-0.5 flex items-center gap-1.5 pr-8 text-xs text-muted-foreground"
      data-testid="scheduled-task-card-project"
    >
      <ProjectOptionIcon value={project?.id ?? null} className="size-3.5" />
      <span className="truncate" data-user-text={name === t.common.noProject ? undefined : ''}>
        {name}
      </span>
    </div>
  )
}

/** Whether a scheduled task runs by itself, and when; or that a run of it is starting. */
function CardStatus({ task }: { task: ScheduledTask }) {
  const t = useMessages()
  const running = useScheduledStore((state) => state.runningIds.includes(task.id))
  const status = scheduledTaskStatus(task)
  const schedule = scheduleText(task.schedule)
  return (
    <span className="min-w-0 truncate" data-testid="scheduled-task-card-status">
      {running
        ? t.sessions.states.starting
        : status === 'manual'
          ? schedule
          : `${t.scheduled[status]} · ${schedule}`}
    </span>
  )
}

/**
 * A scheduled task among the others: its project, its name, the start of its
 * instructions, whether and when it runs by itself, and with which agent. The
 * light of its latest run is at its top right, where the button of its menu
 * shows while it is pointed at, or has the keyboard; a right click opens the
 * menu too. A click anywhere else shows its page.
 */
export function ScheduledCard({
  task,
  onOpen,
  ...actions
}: CardActions & {
  task: ScheduledTask
  onOpen(): void
}) {
  const t = useMessages()
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <li
            className="group/card relative flex flex-col gap-1.5 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/15 hover:bg-muted/30 has-data-popup-open:border-foreground/15 has-data-popup-open:bg-muted/30"
            data-testid="scheduled-task-card"
            data-task-id={task.id}
            data-status={scheduledTaskStatus(task)}
          />
        }
      >
        <CardProject task={task} />
        <h2 className="truncate text-sm font-medium" data-user-text="">
          {task.name}
        </h2>
        <p
          className="line-clamp-2 text-[0.8125rem]/5 wrap-anywhere whitespace-pre-line text-muted-foreground"
          data-user-text=""
        >
          {promptPreview(task.prompt)}
        </p>
        {/* Where both do not fit on a line, the agent has the next one. */}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-3 text-xs text-muted-foreground">
          <CardStatus task={task} />
          <TaskAgentTag taskId={task.id} agentId={task.agentId} />
        </div>
        {/* Over all of it but its menu. */}
        <button
          type="button"
          onClick={onOpen}
          className="absolute -inset-px cursor-pointer rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label={task.name}
          data-card=""
          data-testid="scheduled-task-card-open"
        />
        <TaskLight
          task={task}
          className="pointer-events-none absolute top-4.5 right-4.5 group-hover/card:opacity-0 group-has-focus-visible/card:opacity-0 group-has-data-popup-open/card:opacity-0"
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute top-2.5 right-3 text-muted-foreground opacity-0 group-hover/card:opacity-100 group-has-focus-visible/card:opacity-100 aria-expanded:opacity-100"
                aria-label={t.common.moreActions(task.name)}
                data-testid="scheduled-task-menu"
              />
            }
          >
            <Icon icon={EllipsisIcon} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-40 [app-region:no-drag]">
            <CardMenuEntries components={dropdownMenuParts} task={task} {...actions} />
          </DropdownMenuContent>
        </DropdownMenu>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-auto min-w-40 [app-region:no-drag]">
        <CardMenuEntries components={contextMenuParts} task={task} {...actions} />
      </ContextMenuContent>
    </ContextMenu>
  )
}
