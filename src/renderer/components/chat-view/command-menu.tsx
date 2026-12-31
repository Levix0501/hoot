import { useEffect, useState } from 'react'
import type { ChatViewCommand } from '../../../shared/chat-view'
import type { CodingToolId } from '../../../shared/tools'
import { useMessages } from '../../lib/messages'

/** Lists the commands a message can become. */
export type ListCommands = () => Promise<readonly ChatViewCommand[]>

/** Commands last seen for each tool in a running session, offered before the first message too. */
const knownCommands = new Map<CodingToolId, readonly ChatViewCommand[]>()

export function rememberCommands(tool: CodingToolId, commands: readonly ChatViewCommand[]): void {
  if (commands.length > 0) knownCommands.set(tool, commands)
}

export function lastCommandsOf(tool: CodingToolId): readonly ChatViewCommand[] {
  return knownCommands.get(tool) ?? []
}

/** The commands that `list` lists, asked for anew each time they are `wanted`. */
export function useCommands(list: ListCommands, wanted: boolean): readonly ChatViewCommand[] {
  const [commands, setCommands] = useState<readonly ChatViewCommand[]>([])
  useEffect(() => {
    if (!wanted) return
    let current = true
    void list()
      .then((listed) => {
        if (current) setCommands(listed)
      })
      .catch((error: unknown) => console.error('Could not list the commands of a session:', error))
    return () => {
      current = false
    }
  }, [list, wanted])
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

/** The commands a message that starts with a slash can become, over the box it is written in, which they are as wide as. */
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
    <div className="message-surface absolute inset-x-0 bottom-full z-20 mb-2 overflow-hidden rounded-[1.25rem] [corner-shape:superellipse(1.5)]">
      <div
        id={id}
        role="listbox"
        aria-label={chatView.commands}
        className="max-h-73 overflow-y-auto px-1.5 fade-y-2 scroll-py-1.5 before:-mb-0.5 after:-mt-0.5 [--fade:var(--message-box)]! [--scrollbar-gutter:8px]"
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
    </div>
  )
}
