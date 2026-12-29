import { useEffect, useState } from 'react'
import type { ChatViewCommand } from '../../../shared/chat-view'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'

/** The commands a session's agent takes, asked for anew each time they are `wanted`. */
export function useCommands(sessionId: string, wanted: boolean): readonly ChatViewCommand[] {
  const [commands, setCommands] = useState<readonly ChatViewCommand[]>([])
  useEffect(() => {
    if (!wanted) return
    let current = true
    void api
      .listChatViewCommands(sessionId)
      .then((listed) => {
        if (current) setCommands(listed)
      })
      .catch((error: unknown) => console.error('Could not list the commands of a session:', error))
    return () => {
      current = false
    }
  }, [sessionId, wanted])
  return commands
}

/** The id of a command's row in the menu `id`, by its place. */
export function commandRowId(id: string, index: number): string {
  return `${id}-${index}`
}

/** Scrolls a row of the menu into sight. */
function showRow(row: HTMLElement | null): void {
  row?.scrollIntoView({ block: 'nearest' })
}

/** The commands a message that starts with a slash can become, over where it is written. */
export function CommandMenu({
  id,
  commands,
  active,
  onActive,
  onPick,
}: {
  id: string
  commands: readonly ChatViewCommand[]
  active: number
  onActive: (index: number) => void
  onPick: (command: ChatViewCommand) => void
}) {
  const { chatView } = useMessages()
  return (
    <div
      id={id}
      role="listbox"
      aria-label={chatView.commands}
      className="absolute inset-x-0 bottom-full z-10 mb-2 max-h-73 overflow-y-auto rounded-xl border bg-popover px-1 text-popover-foreground fade-y-2/popover scroll-py-1 before:-mb-1 after:-mt-1 shadow-md [--scrollbar-gutter:8px]"
      data-testid="chat-commands"
    >
      {commands.map((command, index) => (
        <div
          key={command.name}
          ref={index === active ? showRow : undefined}
          id={commandRowId(id, index)}
          role="option"
          aria-selected={index === active}
          className="relative flex h-8 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[0.8125rem] aria-selected:z-2 aria-selected:bg-accent"
          onMouseMove={() => onActive(index)}
          // The keyboard stays where the message is written.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(command)}
        >
          <span className="shrink-0">/{command.name}</span>
          <span className="min-w-0 truncate text-muted-foreground">{command.description}</span>
        </div>
      ))}
    </div>
  )
}
