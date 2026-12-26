import {
  CirclePauseIcon,
  CirclePlayIcon,
  EllipsisIcon,
  PencilIcon,
  PlayIcon,
  Trash2Icon,
} from 'lucide-react'
import {
  promptPreview,
  scheduledTaskStatus,
  type ScheduledTask,
} from '../../../shared/scheduled-tasks'
import { useMessages } from '../../lib/messages'
import { scheduleText } from '../../lib/schedule-text'
import { useScheduledStore } from '../../store/scheduled-store'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from '../menu-parts'
import { Button } from '../ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '../ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { TaskAgentTag } from './scheduled-pickers'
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
        <PlayIcon />
        {t.scheduled.runNow}
      </Item>
      {scheduledTaskStatus(task) !== 'manual' && (
        <Item
          onClick={() => void updateTask(task.id, { paused: !task.paused })}
          data-testid="scheduled-task-menu-pause"
        >
          {task.paused ? <CirclePlayIcon /> : <CirclePauseIcon />}
          {task.paused ? t.scheduled.resume : t.scheduled.pause}
        </Item>
      )}
      <Item onClick={onEdit} data-testid="scheduled-task-menu-edit">
        <PencilIcon />
        {t.scheduled.editMenu}
      </Item>
      <Separator />
      <Item variant="destructive" onClick={onDelete} data-testid="scheduled-task-menu-delete">
        <Trash2Icon />
        {t.scheduled.deleteMenu}
      </Item>
    </>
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
 * A scheduled task among the others: its name, the start of its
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
        <h2 className="truncate pr-8 text-sm font-medium" data-user-text="">
          {task.name}
        </h2>
        <p
          className="line-clamp-2 text-[13px]/5 wrap-anywhere whitespace-pre-line text-muted-foreground"
          data-user-text=""
        >
          {promptPreview(task.prompt)}
        </p>
        <div className="mt-auto flex items-center justify-between gap-4 pt-3 text-xs text-muted-foreground">
          <CardStatus task={task} />
          <TaskAgentTag
            taskId={task.id}
            agentId={task.agentId}
            // Where both do not fit, it gives way first, down to its icon.
            className="min-w-3.5 shrink-999"
          />
        </div>
        {/* Over all of it but its menu. */}
        <button
          type="button"
          onClick={onOpen}
          className="absolute -inset-px cursor-default rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label={task.name}
          data-card=""
          data-testid="scheduled-task-card-open"
        />
        <TaskLight
          task={task}
          className="pointer-events-none absolute top-5 right-4.5 group-hover/card:opacity-0 group-has-focus-visible/card:opacity-0 group-has-data-popup-open/card:opacity-0"
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute top-3 right-3 text-muted-foreground opacity-0 group-hover/card:opacity-100 group-has-focus-visible/card:opacity-100 aria-expanded:opacity-100"
                aria-label={t.common.moreActions(task.name)}
                data-testid="scheduled-task-menu"
              />
            }
          >
            <EllipsisIcon />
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
