import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  chosenSchedule,
  DEFAULT_SCHEDULE,
  scheduleChoice,
  scheduleProblem,
  type ScheduleChoice,
} from '../../../shared/schedule'
import {
  normalizeScheduledTaskName,
  promptText,
  SCHEDULED_TASK_NAME_MAX_LENGTH,
  SCHEDULED_TASK_PROMPT_MAX_LENGTH,
  type ScheduledTask,
  type ScheduledTaskChanges,
  type ScheduledTaskDraft,
} from '../../../shared/scheduled-tasks'
import { computerOfId, projectsOfIssueComputer, sameComputer } from '../../lib/issue-projects'
import { rich, useMessages } from '../../lib/messages'
import { isSubmitKey, MODIFIER_KEYS } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { focusAfterOverlay, useAppStore } from '../../store/app-store'
import { useScheduledStore } from '../../store/scheduled-store'
import { useComputers, useIssueProjects } from '../issues/use-issue-projects'
import { isEnter } from '../tasks/project-picker'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Input } from '../ui/input'
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '../ui/input-group'
import { Label } from '../ui/label'
import { ScheduleFields } from './schedule-fields'
import { TaskAgentPicker, TaskPlacePicker, TaskProjectPicker } from './scheduled-pickers'

/** What of a task its form can open on. */
export type ScheduledTaskField = 'name' | 'instructions' | 'schedule'

/** What the form is open for: a new task in a project, or one there is. */
export type ScheduledTaskFormTarget =
  | { kind: 'new'; projectId: number | null }
  | { kind: 'edit'; task: ScheduledTask; field: ScheduledTaskField }

/** A task as the form has it, with its schedule as it is picked there. */
type Draft = Omit<ScheduledTaskDraft, 'schedule' | 'pinned'> & { schedule: ScheduleChoice }

function draftFor(target: ScheduledTaskFormTarget): Draft {
  if (target.kind === 'new') {
    return {
      name: '',
      prompt: '',
      projectId: target.projectId,
      target: 'local',
      agentId: null,
      schedule: scheduleChoice(DEFAULT_SCHEDULE),
    }
  }
  const { name, prompt, projectId, target: place, agentId, schedule } = target.task
  return {
    name,
    prompt: promptText(prompt),
    projectId,
    target: place,
    agentId,
    schedule: scheduleChoice(schedule),
  }
}

/** The task that the form's draft stands for. */
function draftedTask(draft: Draft): ScheduledTaskDraft {
  return {
    ...draft,
    name: normalizeScheduledTaskName(draft.name),
    prompt: draft.prompt.trim(),
    schedule: chosenSchedule(draft.schedule),
  }
}

const FIELDS = ['name', 'prompt', 'projectId', 'target', 'agentId', 'schedule'] as const

/** What is different in `after`; `null` for nothing. */
function changesOf(
  before: ScheduledTaskDraft,
  after: ScheduledTaskDraft,
): ScheduledTaskChanges | null {
  const changed = FIELDS.filter((field) => before[field] !== after[field])
  if (changed.length === 0) return null
  const changes: ScheduledTaskChanges = { ...after }
  for (const field of FIELDS) if (!changed.includes(field)) delete changes[field]
  return changes
}

/** A field of the form under its label, and under it what is wrong with it. */
function Field({
  id,
  label,
  problem,
  children,
}: {
  id: string
  label: string
  problem?: string | null
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id} className="w-fit">
        {label}
      </Label>
      {children}
      {problem && (
        <p id={`${id}-problem`} className="text-xs text-destructive" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}

/** Asks before the form closes with changes that were not saved. */
function DiscardDialog({
  open,
  onKeep,
  onDiscard,
}: {
  open: boolean
  onKeep(): void
  onDiscard(): void
}) {
  const t = useMessages()
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onKeep()
      }}
    >
      <AlertDialogContent data-testid="scheduled-task-discard-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t.files.discardTitle}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="scheduled-task-discard-cancel">
            {t.scheduled.keepEditing}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={onDiscard}
            data-testid="scheduled-task-discard-confirm"
          >
            {t.files.discardChanges}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The form for one task, whose state is that of one time it is open. */
function TaskForm({
  target,
  open,
  onClose,
}: {
  target: ScheduledTaskFormTarget
  open: boolean
  onClose(): void
}) {
  const t = useMessages()
  const createTask = useScheduledStore((state) => state.createTask)
  const updateTask = useScheduledStore((state) => state.updateTask)
  const editing = target.kind === 'edit' ? target.task.id : null

  const [start] = useState(() => draftFor(target))
  const [draft, setDraft] = useState(start)
  const change = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }))
  const task = draftedTask(draft)
  const changes = changesOf(draftedTask(start), task)
  // What is missing is only said once it kept the task from being saved.
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const [discarding, setDiscarding] = useState(false)

  const id = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const projectRef = useRef<HTMLButtonElement>(null)
  const frequencyRef = useRef<HTMLButtonElement>(null)
  const expressionRef = useRef<HTMLInputElement>(null)

  const allProjects = useIssueProjects()
  const computers = useComputers()
  // A task stays on its computer: an edited one is offered that computer's
  // projects alone, a new one every computer's.
  const projects = useMemo(
    () => (editing === null ? allProjects : projectsOfIssueComputer(allProjects, editing)),
    [allProjects, editing],
  )
  // Where it runs, whose agents it runs with and whose clock it goes by.
  const place = editing ?? draft.projectId
  const computer = place === null ? null : (computerOfId(computers, place) ?? null)

  const noName = task.name === ''
  const noPrompt = task.prompt === ''
  const noProject = task.projectId === null
  const noSchedule = task.schedule !== null && scheduleProblem(task.schedule) !== null

  const save = async () => {
    if (saving) return
    if (noName || noPrompt || noProject || noSchedule) {
      setTried(true)
      const first = noName ? nameRef : noPrompt ? promptRef : noProject ? projectRef : expressionRef
      first.current?.focus()
      return
    }
    setSaving(true)
    const saved =
      changes === null ||
      (await (editing === null ? createTask(task) : updateTask(editing, changes))) !== null
    setSaving(false)
    if (saved) onClose()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || saving) return
        if (changes === null) onClose()
        else setDiscarding(true)
      }}
    >
      <DialogContent
        className={cn(
          'flex max-h-[calc(100dvh-3rem)] flex-col gap-0 p-0 sm:max-w-xl',
          // Dimmed under the question whether to discard the changes.
          'data-nested-dialog-open:after:absolute data-nested-dialog-open:after:inset-0 data-nested-dialog-open:after:rounded-[inherit] data-nested-dialog-open:after:bg-black/10',
        )}
        initialFocus={() => {
          if (target.kind === 'new' || target.field === 'name') return nameRef.current
          if (target.field === 'schedule') return frequencyRef.current
          promptRef.current?.setSelectionRange(draft.prompt.length, draft.prompt.length)
          return promptRef.current
        }}
        finalFocus={focusAfterOverlay}
        onKeyDown={(event) => {
          // React hands on the keys of its open menus too.
          if (!event.currentTarget.contains(event.target as Node) || !isSubmitKey(event)) return
          event.preventDefault()
          void save()
        }}
        data-testid="scheduled-task-form"
      >
        <DialogHeader className="shrink-0 px-5 pt-3.5 pb-4">
          <DialogTitle>{editing === null ? t.scheduled.new : t.scheduled.edit}</DialogTitle>
        </DialogHeader>
        <div className="-mt-3 flex min-h-0 flex-col gap-5 overflow-y-auto pl-5 scrollbar-pr-5 fade-y-4/popover before:-mb-5 after:-mt-4">
          <Field
            id={`${id}-name`}
            label={t.common.name}
            problem={tried && noName ? t.scheduled.needsName : null}
          >
            <Input
              ref={nameRef}
              id={`${id}-name`}
              value={draft.name}
              maxLength={SCHEDULED_TASK_NAME_MAX_LENGTH}
              onChange={(event) => change({ name: event.target.value })}
              onKeyDown={(event) => {
                if (!isEnter(event) || event.metaKey || event.ctrlKey) return
                event.preventDefault()
                promptRef.current?.focus()
              }}
              aria-invalid={(tried && noName) || undefined}
              aria-describedby={tried && noName ? `${id}-name-problem` : undefined}
              autoComplete="off"
              data-user-text=""
              data-testid="scheduled-task-form-name"
            />
          </Field>
          <Field
            id={`${id}-prompt`}
            label={t.scheduled.instructions}
            problem={
              !tried
                ? null
                : noPrompt
                  ? t.scheduled.needsInstructions
                  : noProject
                    ? t.scheduled.needsProject
                    : null
            }
          >
            <InputGroup>
              <InputGroupTextarea
                ref={promptRef}
                id={`${id}-prompt`}
                // Of six lines at least, and as high as it takes up to a third of the window.
                className="max-h-[max(6lh+1rem,34dvh)] min-h-[calc(6lh+1rem)] overflow-y-auto font-content text-(length:--content-font-size)/[calc(1.25*var(--content-rem))]"
                value={draft.prompt}
                maxLength={SCHEDULED_TASK_PROMPT_MAX_LENGTH}
                onChange={(event) => change({ prompt: event.target.value })}
                aria-invalid={(tried && noPrompt) || undefined}
                aria-describedby={tried && noPrompt ? `${id}-prompt-problem` : undefined}
                data-user-text=""
                data-testid="scheduled-task-form-prompt"
              />
              <InputGroupAddon
                align="block-end"
                className="gap-0.5 px-1.5 pb-1.5 max-sm:flex-wrap"
                onClick={(event) => {
                  if (event.target === event.currentTarget) promptRef.current?.focus()
                }}
              >
                <TaskProjectPicker
                  value={draft.projectId}
                  onChange={(projectId) =>
                    change({
                      projectId,
                      // Another computer's agents are not this one's: it starts with the default there.
                      ...(!sameComputer(projectId ?? 0, draft.projectId ?? 0) && { agentId: null }),
                    })
                  }
                  projects={projects}
                  computer={computer}
                  invalid={tried && noProject}
                  triggerRef={projectRef}
                />
                <TaskPlacePicker
                  value={draft.target}
                  onChange={(picked) => change({ target: picked })}
                />
                <TaskAgentPicker
                  computer={computer}
                  value={draft.agentId}
                  onChange={(agentId) => change({ agentId })}
                  className="ml-auto"
                />
              </InputGroupAddon>
            </InputGroup>
          </Field>
          <Field id={`${id}-frequency`} label={t.scheduled.frequency}>
            <ScheduleFields
              id={`${id}-frequency`}
              value={draft.schedule}
              onChange={(schedule) => change({ schedule })}
              tried={tried}
              elsewhere={computer !== null}
              frequencyRef={frequencyRef}
              expressionRef={expressionRef}
            />
          </Field>
        </div>
        <DialogFooter className="m-0 shrink-0 px-5 py-3.5">
          <DialogClose
            render={<Button variant="outline" />}
            data-testid="scheduled-task-form-cancel"
          >
            {t.common.cancel}
          </DialogClose>
          <Button
            disabled={saving}
            aria-keyshortcuts={MODIFIER_KEYS.submitAriaShortcut}
            onClick={() => void save()}
            data-testid="scheduled-task-form-save"
          >
            {editing === null ? t.scheduled.create : t.common.save}
          </Button>
        </DialogFooter>
        <DiscardDialog
          open={discarding}
          onKeep={() => setDiscarding(false)}
          onDiscard={() => {
            setDiscarding(false)
            onClose()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

/**
 * The form a scheduled task is made or edited in: its name, its instructions
 * with where it runs and with which agent under them, and when it runs. It is
 * open while there is a `target`, and asks before it closes with changes.
 */
export function ScheduledTaskDialog({
  target,
  onClose,
}: {
  target: ScheduledTaskFormTarget | null
  onClose(): void
}) {
  // What it was last opened for, which it still shows as it closes.
  const [opened, setOpened] = useState<{ target: ScheduledTaskFormTarget; time: number } | null>(
    null,
  )
  if (target !== null && target !== opened?.target) {
    setOpened({ target, time: (opened?.time ?? 0) + 1 })
  }
  if (opened === null) return null
  return (
    <TaskForm key={opened.time} target={opened.target} open={target !== null} onClose={onClose} />
  )
}

/** Asks before a scheduled task is deleted, with the history of its runs. */
export function DeleteScheduledTaskDialog({
  task,
  onClose,
}: {
  task: ScheduledTask | null
  onClose(): void
}) {
  const t = useMessages()
  const deleteTask = useScheduledStore((state) => state.deleteTask)
  // The last one asked about, which it still shows as it closes.
  const [shown, setShown] = useState(task)
  const [deleting, setDeleting] = useState(false)
  if (task !== null && task !== shown) setShown(task)
  // Those in worktrees stay there.
  const archives = useAppStore((state) =>
    state.savedSessions.some(
      ({ id, worktreePath }) =>
        worktreePath === null && shown?.runs.some(({ sessionId }) => sessionId === id),
    ),
  )

  return (
    <AlertDialog
      open={task !== null}
      onOpenChange={(open) => {
        if (!open && !deleting) onClose()
      }}
    >
      <AlertDialogContent finalFocus={focusAfterOverlay} data-testid="scheduled-task-delete-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t.scheduled.deleteTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {rich(
              t.scheduled.deleteBody(
                <span className="font-medium break-words text-foreground">{shown?.name}</span>,
              ),
            )}
            {archives && t.common.sentenceGap + t.scheduled.deleteArchives}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>{t.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={deleting}
            onClick={() => {
              if (!task || deleting) return
              setDeleting(true)
              void deleteTask(task.id).finally(() => {
                setDeleting(false)
                onClose()
              })
            }}
            data-testid="scheduled-task-delete-confirm"
          >
            {t.common.delete}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
