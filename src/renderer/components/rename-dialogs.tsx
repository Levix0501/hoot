import { useLayoutEffect, useRef, useState } from 'react'
import { defaultSessionName, sessionName } from '../../shared/session'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
import { editedName, entryStem } from '../../shared/files'
import { useMessages } from '../lib/messages'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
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
import { useOneAtATime } from './use-one-at-a-time'

/** The name field and buttons of a rename dialog, which start from the name something has. */
function RenameForm({
  title,
  name: initialName,
  selected = initialName.length,
  placeholder,
  ariaLabel,
  testId,
  onRename,
}: {
  title: string
  name: string
  /** How much of the name, from its start, what is typed replaces: by default all of it. */
  selected?: number
  /** The name an empty one gives it; without it, the name cannot be empty. */
  placeholder?: string
  ariaLabel: string
  testId: string
  onRename: (name: string) => void | Promise<void>
}) {
  const t = useMessages()
  const [name, setName] = useState(initialName)
  const rename = useOneAtATime()
  const field = useRef<HTMLInputElement>(null)
  // Only as the dialog opens: a session's name may change while another is typed.
  const [replaced] = useState(selected)
  useLayoutEffect(() => field.current?.setSelectionRange(0, replaced), [replaced])

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        void rename(async () => onRename(name))
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <Input
        ref={field}
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoFocus
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        aria-label={ariaLabel}
        data-testid={testId}
      />
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />} data-testid={`${testId}-cancel`}>
          {t.common.cancel}
        </DialogClose>
        <Button
          type="submit"
          disabled={placeholder === undefined && name.trim() === ''}
          data-testid={`${testId}-confirm`}
        >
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

/**
 * Renames a file from its tab: Rename or Enter gives it the name typed, and
 * Cancel or Esc keeps its name. A Markdown file is named without its
 * extension here, and keeps it; of another file's name, what comes before
 * the extension is selected. The dialog stays open when the file cannot have
 * the name, which a toast says.
 */
export function RenameFileDialog() {
  const t = useMessages()
  const renaming = useFilesStore((state) => state.renaming)
  const finishRenaming = useFilesStore((state) => state.finishRenaming)
  // Kept while the dialog fades out after it closes.
  const [shown, setShown] = useState(renaming)
  if (renaming !== null && renaming !== shown) setShown(renaming)

  return (
    <Dialog
      open={renaming !== null}
      onOpenChange={(open) => {
        if (!open) void finishRenaming(null)
      }}
    >
      <DialogContent
        showCloseButton={false}
        finalFocus={focusAfterOverlay}
        data-testid="rename-file-dialog"
      >
        {shown !== null && (
          <RenameForm
            key={shown.path}
            title={t.files.renameFile}
            name={editedName(shown.path)}
            selected={entryStem(shown.path).length}
            ariaLabel={t.common.name}
            testId="file-rename-input"
            onRename={finishRenaming}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
