import { useState } from 'react'
import { chatName } from '../../shared/chats'
import { rich, useMessages } from '../lib/messages'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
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

/**
 * Asks before an archived chat or saved session is deleted for good, as the
 * Archive page's Delete does: the session leaves Hoot for good, and a chat's
 * own folder goes to the Trash.
 */
export function DeleteArchivedSessionDialog() {
  const t = useMessages()
  const record = useAppStore((state) =>
    state.sessionDeletion === null
      ? undefined
      : state.archivedSessions.find((entry) => entry.id === state.sessionDeletion),
  )
  const answerDeleteSession = useAppStore((state) => state.answerDeleteSession)
  // Kept while the dialog fades out after the answer.
  const [name, setName] = useState('')
  if (record && chatName(record) !== name) setName(chatName(record))

  return (
    <AlertDialog
      open={record !== undefined}
      onOpenChange={(open) => {
        if (!open) void answerDeleteSession(false)
      }}
    >
      <AlertDialogContent data-testid="delete-session-dialog" finalFocus={focusAfterOverlay}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t.archive.deleteTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {rich(
              t.archive.deleteBody(
                <span
                  className="font-medium text-foreground [overflow-wrap:anywhere]"
                  data-session-name=""
                >
                  {name}
                </span>,
              ),
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="delete-session-cancel">
            {t.common.cancel}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => void answerDeleteSession(true)}
            data-testid="delete-session-confirm"
          >
            {t.archive.deleteSession}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
