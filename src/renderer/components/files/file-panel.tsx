import { FolderTreeIcon } from '@hugeicons/core-free-icons'
import { useState } from 'react'
import { trashName } from '../../../shared/file-manager'
import { entryName, isFolderPath } from '../../../shared/files'
import { messages } from '../../../shared/i18n/messages'
import { api } from '../../lib/api'
import { rich, useMessages } from '../../lib/messages'
import { focusBeforeOverlays } from '../../lib/overlay-focus'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { trashNameOf, useFilesStore, type Deletion } from '../../store/files-store'
import { Icon } from '../icon'
import { FRAME_BUTTON_CLASS, NavigationButton } from '../navigation-button'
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

/**
 * The button right of the tabs of a pane that shows a file, which shows the
 * folder's file tree next to the file, where it comes to from another pane, or
 * hides it again, with ⌘⇧E as its shortcut. Pressing it leaves the keyboard
 * focus where it is.
 */
export function FilePanelToggle({ paneId, shown }: { paneId: string; shown: boolean }) {
  const t = useMessages()
  const toggleFileTree = useAppStore((state) => state.toggleFileTree)
  return (
    <NavigationButton label={t.files.togglePanel} shortcut="⌘⇧E">
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn(FRAME_BUTTON_CLASS, shown && 'bg-accent text-accent-foreground')}
        onClick={() => toggleFileTree(paneId)}
        aria-label={t.files.togglePanel}
        aria-pressed={shown}
        data-testid="toggle-file-panel"
      >
        <Icon icon={FolderTreeIcon} />
      </Button>
    </NavigationButton>
  )
}

/** What the dialog asks of a deletion: its title, and what goes to the Trash. */
function deletionQuestion(deletion: Deletion): { title: string; what: string | null } {
  const [only] = deletion.entries
  if (deletion.entries.length > 1 || only === undefined) {
    return { title: messages().files.deleteItemsTitle(deletion.entries.length), what: null }
  }
  return {
    title: isFolderPath(only)
      ? messages().files.deleteFolderTitle
      : messages().files.deleteFileTitle,
    what: only,
  }
}

/**
 * Asks before entries of a file panel's folder go to the Trash (the Recycle
 * Bin on Windows, of the computer the folder is on), with what is in them,
 * as their menu's Delete or ⌘⌫ in the tree asks for.
 */
export function DeleteEntriesDialog() {
  const t = useMessages()
  const deleting = useFilesStore((state) => state.deleting)
  const answerDelete = useFilesStore((state) => state.answerDelete)
  // Kept while the dialog fades out after the answer.
  const [shown, setShown] = useState<Deletion | null>(null)
  if (deleting !== null && deleting !== shown) setShown(deleting)
  const question = shown === null ? null : deletionQuestion(shown)
  const trash = shown === null ? trashName(api.platform) : trashNameOf(shown.folder)
  return (
    <AlertDialog
      open={deleting !== null}
      onOpenChange={(open) => {
        if (!open) answerDelete(false)
      }}
    >
      <AlertDialogContent finalFocus={focusBeforeOverlays} data-testid="delete-entries-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{question?.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {question?.what != null
              ? rich(
                  (isFolderPath(question.what) ? t.files.trashFolderBody : t.files.trashFileBody)(
                    <span className="font-medium text-foreground [overflow-wrap:anywhere]">
                      {entryName(question.what)}
                    </span>,
                    trash,
                  ),
                )
              : t.files.trashItemsBody(trash)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="delete-entries-cancel">
            {t.common.cancel}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => answerDelete(true)}
            data-testid="delete-entries-confirm"
          >
            {t.files.moveTo(trash)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
