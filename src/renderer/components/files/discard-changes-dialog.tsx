import { useState, type ComponentProps } from 'react'
import { entryName } from '../../../shared/files'
import { rich, useMessages } from '../../lib/messages'
import { useFilesStore } from '../../store/files-store'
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

/** Asks before a tab is closed whose changes could not be saved, which closing it discards. */
export function DiscardChangesDialog({
  finalFocus,
}: {
  /** Where the keyboard focus goes as it closes, instead of back to what had it. */
  finalFocus?: ComponentProps<typeof AlertDialogContent>['finalFocus']
}) {
  const t = useMessages()
  const discarding = useFilesStore((state) => state.discarding)
  const confirmDiscard = useFilesStore((state) => state.confirmDiscard)
  const cancelDiscard = useFilesStore((state) => state.cancelDiscard)
  const askNextDiscard = useFilesStore((state) => state.askNextDiscard)
  // Kept while the dialog fades out after the answer.
  const [name, setName] = useState('')
  if (discarding !== null && entryName(discarding.path) !== name) {
    setName(entryName(discarding.path))
  }
  return (
    <AlertDialog
      open={discarding !== null}
      onOpenChange={(open) => {
        if (!open) cancelDiscard()
      }}
      // It opens for the next tab only once it has faded out, so that a double
      // click on its button discards the changes of one.
      onOpenChangeComplete={(open) => {
        if (!open) void askNextDiscard()
      }}
    >
      <AlertDialogContent finalFocus={finalFocus} data-testid="discard-file-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t.files.discardTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {rich(
              t.files.discardBody(
                <span className="font-medium text-foreground [overflow-wrap:anywhere]">
                  {name}
                </span>,
              ),
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="discard-file-cancel">{t.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={confirmDiscard}
            data-testid="discard-file-confirm"
          >
            {t.files.discardChanges}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
