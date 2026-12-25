import { PlayIcon } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import {
  ROUTINE_NAME_MAX_LENGTH,
  emptyRoutineDraft,
  isRoutineValid,
  normalizeRoutineName,
  type Routine,
  type RoutineDraft,
} from '../../../shared/routines'
import { computerOfId, projectsOfIssueComputer, sameComputer } from '../../lib/issue-projects'
import { rich, useMessages } from '../../lib/messages'
import { MODIFIER_KEYS } from '../../lib/shortcuts'
import { focusAfterOverlay } from '../../store/app-store'
import { useRoutinesStore } from '../../store/routines-store'
import { ComposerDialog, type ComposerDialogHandle } from '../composer-dialog'
import { useComputers, useIssueProjects } from '../issues/use-issue-projects'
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
import { Kbd } from '../ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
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
  const t = useMessages()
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
      <AlertDialogContent finalFocus={focusAfterOverlay} data-testid="routine-delete-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t.routines.deleteTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {rich(
              t.routines.deleteBody(
                <span className="font-medium break-words text-foreground">{shownName}</span>,
              ),
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>{t.common.cancel}</AlertDialogCancel>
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
            {t.common.delete}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * Shared composer modal for creating or editing a routine with a rich-text
 * Markdown instruction editor.
 */
export function RoutineComposerDialog({
  target,
  onClose,
}: {
  target: RoutineEditorTarget
  onClose(): void
}) {
  const t = useMessages()
  const routine = useRoutinesStore((state) =>
    target?.kind === 'edit'
      ? state.routines.find((candidate) => candidate.id === target.routineId)
      : undefined,
  )
  const createRoutine = useRoutinesStore((state) => state.createRoutine)
  const updateRoutine = useRoutinesStore((state) => state.updateRoutine)
  const runRoutine = useRoutinesStore((state) => state.runRoutine)

  const open = target !== null && (target.kind === 'new' || routine !== undefined)
  const [activeTarget, setActiveTarget] = useState<RoutineEditorTarget>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [draft, setDraft] = useState<RoutineDraft>(() => emptyRoutineDraft(null))
  const [promptEmpty, setPromptEmpty] = useState(true)
  // A fresh editor per open session so it loads the new or edited routine's Markdown.
  const [editorKey, setEditorKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const composer = useRef<ComposerDialogHandle>(null)

  if (
    target !== activeTarget ||
    (target?.kind === 'edit' && routine !== undefined && editingId !== routine.id)
  ) {
    setActiveTarget(target)
    if (target !== null) {
      const nextEdit = target.kind === 'edit' && routine !== undefined
      const nextDraft = nextEdit
        ? draftFromRoutine(routine)
        : emptyRoutineDraft(target.kind === 'new' ? target.projectId : null)
      setEditingId(nextEdit ? routine.id : null)
      setDraft(nextDraft)
      setPromptEmpty(nextDraft.prompt.trim() === '')
      setEditorKey((key) => key + 1)
      setSaving(false)
    }
  }

  const isEdit = editingId !== null
  const canSave =
    !saving &&
    normalizeRoutineName(draft.name) !== '' &&
    !promptEmpty &&
    // It runs in its project.
    draft.projectId !== null

  const allProjects = useIssueProjects()
  const computers = useComputers()
  // A routine stays on its computer: an edited one is offered that computer's
  // projects alone, a new one every computer's.
  const projects = useMemo(
    () => (editingId === null ? allProjects : projectsOfIssueComputer(allProjects, editingId)),
    [allProjects, editingId],
  )
  const routineComputer = editingId === null ? null : (computerOfId(computers, editingId) ?? null)
  // Where it runs, whose agents it runs with.
  const computer =
    editingId !== null
      ? routineComputer
      : draft.projectId === null
        ? null
        : (computerOfId(computers, draft.projectId) ?? null)

  const save = async (andRun: boolean) => {
    if (saving) return
    const prompt = composer.current?.flush() ?? draft.prompt
    const currentDraft: RoutineDraft = { ...draft, prompt }
    if (!isRoutineValid(currentDraft) || currentDraft.projectId === null) return
    setSaving(true)
    try {
      const saved =
        editingId !== null
          ? await updateRoutine(editingId, currentDraft)
          : await createRoutine(currentDraft)
      if (!saved) return
      onClose()
      if (andRun) void runRoutine(saved.id)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ComposerDialog
      ref={composer}
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      headerPrefix={
        <RoutineProjectPicker
          value={draft.projectId}
          onChange={(projectId) =>
            setDraft((current) => ({
              ...current,
              projectId,
              // Another computer's agents are not this one's: it starts with the default there.
              agentId:
                editingId !== null || sameComputer(projectId ?? 0, current.projectId ?? 0)
                  ? current.agentId
                  : null,
            }))
          }
          projects={projects}
          computer={routineComputer}
        />
      }
      heading={isEdit ? t.routines.edit : t.routines.new}
      title={draft.name}
      onTitleChange={(name) => setDraft((current) => ({ ...current, name }))}
      titlePlaceholder={t.routines.name}
      titleAriaLabel={t.routines.name}
      titleMaxLength={ROUTINE_NAME_MAX_LENGTH}
      body={draft.prompt}
      onBodyChange={(prompt) => {
        setDraft((current) => ({ ...current, prompt }))
        setPromptEmpty(prompt.trim() === '')
      }}
      onBodyEmptyChange={setPromptEmpty}
      bodyPlaceholder={t.routines.instructionsPlaceholder}
      bodyAriaLabel={t.routines.instructions}
      editorKey={editorKey}
      footerStart={
        <>
          <RoutineAgentPicker
            computer={computer}
            value={draft.agentId}
            onChange={(agentId) => setDraft((current) => ({ ...current, agentId }))}
          />
          {draft.projectId !== null && (
            <RoutineTargetToggle
              value={draft.target}
              onChange={(next) => setDraft((current) => ({ ...current, target: next }))}
            />
          )}
        </>
      }
      footerEnd={
        <>
          <Tooltip>
            <TooltipTrigger render={<span className="flex" />}>
              <Button
                variant="outline"
                size="sm"
                className="disabled:pointer-events-auto"
                disabled={!canSave}
                onClick={() => void save(true)}
                data-testid="routine-composer-save-and-run"
              >
                <PlayIcon className="fill-current" />
                {isEdit ? t.routines.saveAndRun : t.routines.createAndRun}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="flex items-center gap-1">
              {rich(
                (isEdit ? t.routines.toSaveAndRun : t.routines.toCreateAndRun)(
                  <>
                    <Kbd>{MODIFIER_KEYS.mod}</Kbd>
                    <Kbd>{MODIFIER_KEYS.alt}</Kbd>
                    <Kbd>Enter</Kbd>
                  </>,
                ),
              )}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={<span className="flex" />}>
              <Button
                size="sm"
                className="disabled:pointer-events-auto"
                disabled={!canSave}
                aria-keyshortcuts={MODIFIER_KEYS.submitAriaShortcut}
                onClick={() => void save(false)}
                data-testid="routine-composer-save"
              >
                {isEdit ? t.routines.save : t.routines.create}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="flex items-center gap-1">
              {rich(
                (isEdit ? t.routines.toSave : t.routines.toCreate)(
                  <>
                    <Kbd>{MODIFIER_KEYS.mod}</Kbd>
                    <Kbd>Enter</Kbd>
                  </>,
                ),
              )}
            </TooltipContent>
          </Tooltip>
        </>
      }
      onSubmit={(andRun) => void save(andRun)}
      testId="routine-composer-dialog"
      titleTestId="routine-composer-name"
      bodyTestId="routine-composer-prompt"
    />
  )
}
