import { useState, type ComponentProps } from 'react'
import { entryName } from '../../../shared/files'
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

/**
 * Asks before a file is closed whose changes could not be saved, which
 * closing it discards: its tab, or the window of a document (`closing`).
 */
export function DiscardChangesDialog({
  closing = 'tab',
  finalFocus,
}: {
  closing?: 'tab' | 'window'
  /** Where the keyboard focus goes as it closes, instead of back to what had it. */
  finalFocus?: ComponentProps<typeof AlertDialogContent>['finalFocus']
}) {
  const discarding = useFilesStore((state) => state.discarding)
  const confirmDiscard = useFilesStore((state) => state.confirmDiscard)
  const cancelDiscard = useFilesStore((state) => state.cancelDiscard)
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
    >
      <AlertDialogContent finalFocus={finalFocus} data-testid="discard-file-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
          <AlertDialogDescription>
            <span className="font-medium text-foreground [overflow-wrap:anywhere]">{name}</span> has
            changes that could not be saved. Closing its {closing} discards them.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="discard-file-cancel">Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={confirmDiscard}
            data-testid="discard-file-confirm"
          >
            Discard Changes
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
