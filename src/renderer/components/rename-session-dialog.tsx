import { useState } from 'react'
import { defaultSessionName, sessionName } from '../../shared/session'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
import { useMessages } from '../lib/messages'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { Button } from './ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Input } from './ui/input'

/** The name field and buttons of a rename dialog, which start from the name something has. */
function RenameForm({
  title,
  name: initialName,
  placeholder,
  ariaLabel,
  testId,
  onRename,
}: {
  title: string
  name: string
  placeholder: string
  ariaLabel: string
  testId: string
  onRename: (name: string) => void
}) {
  const t = useMessages()
  const [name, setName] = useState(initialName)

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        onRename(name)
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <Input
        value={name}
        onChange={(event) => setName(event.target.value)}
        // All of it, so that what is typed replaces it.
        onFocus={(event) => event.currentTarget.select()}
        autoFocus
        spellCheck={false}
        autoComplete="off"
        // The name an empty one gives it.
        placeholder={placeholder}
        aria-label={ariaLabel}
        data-testid={testId}
      />
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />} data-testid={`${testId}-cancel`}>
          {t.common.cancel}
        </DialogClose>
        <Button type="submit" data-testid={`${testId}-confirm`}>
          {t.sessions.rename}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Renames a session: Rename or Enter gives it the name typed, or its default
 * name again when that is empty; Cancel or Esc keeps its name.
 */
export function RenameSessionDialog() {
  const t = useMessages()
  const session = useAppStore((state) =>
    state.sessions.find((candidate) => candidate.id === state.renamingSessionId),
  )
  const finishRenaming = useAppStore((state) => state.finishRenaming)
  // Kept while the dialog fades out after it closes.
  const [shown, setShown] = useState(session)
  if (session && session !== shown) setShown(session)

  return (
    <Dialog
      open={session !== undefined}
      onOpenChange={(open) => {
        if (!open && session) finishRenaming(session.id, null)
      }}
    >
      <DialogContent
        showCloseButton={false}
        finalFocus={focusAfterOverlay}
        data-testid="rename-session-dialog"
      >
        {shown && (
          <RenameForm
            key={shown.id}
            title={t.sessions.renameSession}
            name={sessionName(shown)}
            placeholder={defaultSessionName(shown.toolId, shown.title, shown.program)}
            ariaLabel={t.sessions.sessionName}
            testId="session-rename-input"
            onRename={(name) => finishRenaming(shown.id, name)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Renames a saved session, as a session's rename dialog renames a session. */
export function RenameSavedSessionDialog() {
  const t = useMessages()
  const saved = useAppStore((state) =>
    state.savedSessions.find((candidate) => candidate.id === state.renamingSavedSessionId),
  )
  const finishRenaming = useAppStore((state) => state.finishRenamingSavedSession)
  const [shown, setShown] = useState<SavedSessionInfo | undefined>(saved)
  if (saved && saved !== shown) setShown(saved)

  return (
    <Dialog
      open={saved !== undefined}
      onOpenChange={(open) => {
        if (!open && saved) finishRenaming(saved.id, null)
      }}
    >
      <DialogContent
        showCloseButton={false}
        finalFocus={focusAfterOverlay}
        data-testid="rename-saved-session-dialog"
      >
        {shown && (
          <RenameForm
            key={shown.id}
            title={t.sessions.renameSession}
            name={chatName(shown)}
            placeholder={defaultSessionName(shown.toolId, shown.title)}
            ariaLabel={t.sessions.sessionName}
            testId="saved-session-rename-input"
            onRename={(name) => finishRenaming(shown.id, name)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
