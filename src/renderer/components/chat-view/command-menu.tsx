import { useEffect, useState } from 'react'
import type { ChatViewCommand } from '../../../shared/chat-view'
import type { CodingToolId } from '../../../shared/tools'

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
