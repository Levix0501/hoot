import { ChevronRightIcon, PlayIcon, XIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import {
  emptyRoutineDraft,
  isRoutineValid,
  type Routine,
  type RoutineDraft,
} from '../../../shared/routines'
import { focusAfterOverlay } from '../../store/app-store'
import { useRoutinesStore } from '../../store/routines-store'
import { TitleField } from '../issues/title-field'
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
import { Dialog, DialogClose, DialogContent, DialogTitle } from '../ui/dialog'
import { Kbd, KbdGroup } from '../ui/kbd'
import { Textarea } from '../ui/textarea'
import { RoutineAgentPicker, RoutineProjectPicker, RoutineTargetToggle } from './routine-pickers'

export type RoutineEditorTarget =
  | { kind: 'new'; projectId: number | null }
  | { kind: 'edit'; routineId: number }
  | null

function draftFromRoutine(routine: Routine): RoutineDraft {
  return {
    name: routine.name,
    prompt: routine.prompt,
    projectId: routine.projectId,
    target: routine.target,
    agentId: routine.agentId,
    pinned: routine.pinned,
  }
}

/** Confirmation dialog before removing a routine permanently. */
export function DeleteRoutineDialog({
  routine,
  onClose,
}: {
  routine: Routine | null
  onClose(): void
}) {
  const deleteRoutine = useRoutinesStore((state) => state.deleteRoutine)
  const [shownName, setShownName] = useState('')
  const [deleting, setDeleting] = useState(false)
  if (routine && routine.name !== shownName) {
    setShownName(routine.name)
  }

  return (
    <AlertDialog
      open={routine !== null}
      onOpenChange={(open) => {
        if (!open && !deleting) onClose()
      }}
    >
      <AlertDialogContent data-testid="routine-delete-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this routine?</AlertDialogTitle>
          <AlertDialogDescription>
            <span className="font-medium break-words text-foreground">{shownName}</span> will be
            deleted permanently.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={deleting}
            onClick={() => {
              if (!routine || deleting) return
              setDeleting(true)
              void deleteRoutine(routine.id).finally(() => {
                setDeleting(false)
                onClose()
              })
            }}
            data-testid="routine-delete-confirm"
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * Linear-style composer modal for creating or editing a routine, patterned on
 * Hoot's `NewIssueDialog`.
 */
export function RoutineComposerDialog({
  target,
  onClose,
}: {
  target: RoutineEditorTarget
  onClose(): void
}) {
  const routine = useRoutinesStore((state) =>
    target?.kind === 'edit'
      ? state.routines.find((candidate) => candidate.id === target.routineId)
      : undefined,
  )
  const open = target !== null && (target.kind === 'new' || routine !== undefined)
  const key =
    target === null
      ? 'closed'
      : target.kind === 'new'
        ? `new-${target.projectId ?? 'none'}`
        : `edit-${target.routineId}`

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      {target !== null && (
        <RoutineComposerBody key={key} target={target} routine={routine} onClose={onClose} />
      )}
    </Dialog>
  )
}

function RoutineComposerBody({
  target,
  routine,
  onClose,
}: {
  target: NonNullable<RoutineEditorTarget>
  routine: Routine | undefined
  onClose(): void
}) {
  const createRoutine = useRoutinesStore((state) => state.createRoutine)
  const updateRoutine = useRoutinesStore((state) => state.updateRoutine)
  const runRoutine = useRoutinesStore((state) => state.runRoutine)

  const isEdit = target.kind === 'edit' && routine !== undefined
  const [draft, setDraft] = useState<RoutineDraft>(() =>
    isEdit
      ? draftFromRoutine(routine)
      : emptyRoutineDraft(target.kind === 'new' ? target.projectId : null),
  )
  const [saving, setSaving] = useState(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const canSave = !saving && isRoutineValid(draft)

  const save = async (andRun: boolean) => {
    if (!canSave) return
    setSaving(true)
    try {
      const saved = isEdit ? await updateRoutine(routine.id, draft) : await createRoutine(draft)
      if (!saved) return
      onClose()
      if (andRun) void runRoutine(saved.id)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      showCloseButton={false}
      initialFocus={titleRef}
      finalFocus={focusAfterOverlay}
      className="top-[max(3rem,8vh)] flex h-[min(74vh,600px)] translate-y-0 flex-col gap-0 overflow-hidden p-0 shadow-2xl sm:max-w-2xl"
      onKeyDownCapture={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter' && event.metaKey && !event.ctrlKey && !event.shiftKey) {
          event.preventDefault()
          event.stopPropagation()
          void save(event.altKey)
        }
      }}
      data-testid="routine-composer-dialog"
    >
      <div className="flex shrink-0 items-center gap-1 pt-3 pr-3 pl-4">
        <RoutineProjectPicker
          value={draft.projectId}
          onChange={(projectId) => setDraft((current) => ({ ...current, projectId }))}
        />
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <DialogTitle className="min-w-0 text-[13px] font-normal">
          {isEdit ? 'Edit routine' : 'New routine'}
        </DialogTitle>
        <div className="flex-1" />
        <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label="Close" />}>
          <XIcon />
        </DialogClose>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-5 pb-6">
        <TitleField
          ref={titleRef}
          value={draft.name}
          onChange={(name) => setDraft((current) => ({ ...current, name }))}
          onEnter={() => promptRef.current?.focus()}
          placeholder="Routine name"
          aria-label="Routine name"
          className="text-2xl leading-tight font-semibold md:text-2xl"
          data-testid="routine-composer-name"
        />
        <Textarea
          ref={promptRef}
          value={draft.prompt}
          onChange={(event) => setDraft((current) => ({ ...current, prompt: event.target.value }))}
          placeholder="Instructions for the agent…"
          aria-label="Instructions"
          className="mt-4 min-h-40 flex-1 resize-none rounded-none border-0 bg-transparent p-0 font-mono text-[13px]/relaxed shadow-none focus-visible:ring-0 dark:bg-transparent"
          data-testid="routine-composer-prompt"
        />
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t px-4 py-3">
        <RoutineAgentPicker
          value={draft.agentId}
          onChange={(agentId) => setDraft((current) => ({ ...current, agentId }))}
        />
        {draft.projectId !== null && (
          <RoutineTargetToggle
            value={draft.target}
            onChange={(next) => setDraft((current) => ({ ...current, target: next }))}
          />
        )}
        <div className="flex-1" />
        <KbdGroup aria-hidden className="mr-1">
          <Kbd>⌘</Kbd>
          <Kbd>↵</Kbd>
        </KbdGroup>
        <Button
          variant="outline"
          size="sm"
          disabled={!canSave}
          onClick={() => void save(true)}
          data-testid="routine-composer-save-and-run"
        >
          <PlayIcon className="fill-current" />
          {isEdit ? 'Save & Run' : 'Create & Run'}
        </Button>
        <Button
          size="sm"
          disabled={!canSave}
          onClick={() => void save(false)}
          data-testid="routine-composer-save"
        >
          {isEdit ? 'Save' : 'Create routine'}
        </Button>
      </div>
    </DialogContent>
  )
}
