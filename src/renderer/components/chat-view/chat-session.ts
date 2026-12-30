import type { PreviewCard } from '@base-ui/react/preview-card'
import { createContext, useContext } from 'react'
import type { ToolId } from '../../../shared/tools'
import type { FilePlace } from '../../lib/file-previews'

/** The session whose chat something is in. */
export interface ChatSession {
  /** What it leads to opens beside this session. */
  id: string
  /** The agent it is with. */
  tool: ToolId
  /** The folder it runs in. */
  folder: string
  /** Whether a message is written there now, which files can be added to. */
  writes: boolean
  /** The look into a file that its name gives (see `FilePreviewCard`). */
  preview: PreviewCard.Handle<FilePlace>
  /** Shows a table large, by its HTML (see `TableViewer`). */
  showTable: (html: string) => void
}

const Context = createContext<ChatSession | null>(null)

export const ChatSessionProvider = Context.Provider

export function useChatSession(): ChatSession {
  const session = useContext(Context)
  if (session === null) throw new Error('This has to be in a chat.')
  return session
}
