import type { SessionUpdate, ToolCallContent } from '@agentclientprotocol/sdk'
import type { ChatViewRow } from '../shared/chat-view'
import { shortened } from '../shared/conversation-parts'

/** What a tool gave back, as text. */
function textOf(content: readonly ToolCallContent[] | null | undefined): string {
  return (content ?? [])
    .flatMap((piece) =>
      piece.type === 'content' && piece.content.type === 'text' ? [piece.content.text] : [],
    )
    .join('\n')
}

/**
 * The rows of what an agent tells of a conversation by the protocol alone:
 * what it wrote, the tools it called, by the titles it gives them, and what
 * came of each. `next` numbers the pieces of what it wrote.
 */
export function updateRows(update: SessionUpdate, next: () => number): ChatViewRow[] {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': {
      const { content } = update
      return content.type === 'text' && content.text.trim() !== ''
        ? [{ id: `text:${next()}`, role: 'assistant', text: content.text }]
        : []
    }
    case 'tool_call': {
      const { toolCallId: id, title, rawInput } = update
      const use = { id, name: title, input: rawInput }
      return [{ id: `${id}/call`, role: 'assistant', text: '', uses: [use] }]
    }
    case 'tool_call_update': {
      const { toolCallId: id, status, content } = update
      if (status !== 'completed' && status !== 'failed') return []
      const result = { id, text: shortened(textOf(content)), isError: status === 'failed' }
      return [{ id: `${id}/result`, role: 'user', text: '', results: [result] }]
    }
    default:
      return []
  }
}
