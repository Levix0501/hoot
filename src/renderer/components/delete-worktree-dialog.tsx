import { useEffect, useState } from 'react'
import { rich, useMessages } from '../lib/messages'
import {
  focusAfterOverlay,
  projectWorktreeRows,
  useAppStore,
  worktreeTitleOf,
  type WorktreeDeletion,
} from '../store/app-store'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog'

/** What the dialog shows of a deletion, kept while it fades out after the answer. */
interface Shown {
  deletion: WorktreeDeletion
  name: string
  /** The branch the project folder has checked out; `null` when it is on none. */
  branch: string | null
}

/**
 * Asks before a worktree is deleted with work that would be lost: changes
 * not committed, or not merged into what the project folder has checked
 * out. Once the worktree is gone without it, or being deleted, as from
 * another computer, it stops asking.
 */
export function DeleteWorktreeDialog() {
  const t = useMessages()
  const deletion = useAppStore((state) => state.worktreeDeletion)
  const answer = useAppStore((state) => state.answerDeleteWorktree)
  const name = useAppStore((state) => {
    if (deletion === null) return null
    const row = projectWorktreeRows(state, deletion.projectRoot).find(
      (worktree) => worktree.path === deletion.path,
    )
    return row === undefined || row.deleting
      ? null
      : worktreeTitleOf(state, deletion.projectRoot, row)
  })
  const branch = useAppStore((state) =>
    deletion === null ? null : (state.projectFolders[deletion.projectRoot]?.branch ?? null),
  )
  const [shown, setShown] = useState<Shown | null>(null)
  if (
    deletion !== null &&
    name !== null &&
    (deletion !== shown?.deletion || name !== shown.name || branch !== shown.branch)
  ) {
    setShown({ deletion, name, branch })
  }

  useEffect(() => {
    if (deletion !== null && name === null) void answer(false)
  }, [deletion, name, answer])

  const discard = shown?.deletion.verb === 'discard'
  return (
    <AlertDialog
      open={deletion !== null && name !== null}
      onOpenChange={(open) => {
        if (!open) void answer(false)
      }}
    >
      <AlertDialogContent finalFocus={focusAfterOverlay} data-testid="delete-worktree-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {discard ? t.worktrees.discardTitle : t.worktrees.deleteTitle}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {rich(
              t.worktrees.lostChanges(
                <span
                  className="font-medium text-foreground [overflow-wrap:anywhere]"
                  data-testid="worktree-delete-name"
                >
                  {shown?.name}
                </span>,
                shown?.branch,
              ),
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="worktree-delete-cancel">
            {t.common.cancel}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => void answer(true)}
            data-testid="worktree-delete-confirm"
          >
            {discard ? t.worktrees.discard : t.worktrees.delete}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
