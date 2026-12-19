import { randomUUID } from 'expo-crypto'
import { create } from 'zustand'
import type { ChatActivity, ChatIssueText } from '../../../src/shared/issue-chat'
import type { CodingToolId } from '../../../src/shared/tools'

/**
 * The phone's conversations with the agent that writes issues on each
 * computer, as the desktop's Tasks page has its own: what was said, what
 * the agent answered, and the issues it wrote, each of which goes to the
 * queue for an agent. Kept while the app runs.
 */

/** An issue the agent wrote, as the phone shows it in the conversation. */
export interface WriterCard extends ChatIssueText {
  id: number
  /** Once it went to the queue: as which issue, for which agent. */
  queued: { issueId: number; harness: CodingToolId } | null
  /** While it is being added to the queue. */
  adding: boolean
}

export type WriterEntry =
  | { key: number; kind: 'user'; text: string }
  | { key: number; kind: 'agent'; text: string }
  | { key: number; kind: 'error'; text: string }
  | { key: number; kind: 'card'; card: WriterCard }

export interface WriterConversation {
  /** Its id, as the computer knows it. */
  id: string
  entries: WriterEntry[]
  /** What the agent is doing while it works on a turn; `null` while it waits for one. */
  working: ChatActivity | null
  /** The project picked over the box, by the computer's id; `null` for none. */
  projectId: number | null
}

export const useWriter = create<{ conversations: Record<string, WriterConversation> }>(() => ({
  conversations: {},
}))

let nextKey = 1

/** A key for an entry or a card, never given twice. */
export function newKey(): number {
  return nextKey++
}

export function newConversation(): WriterConversation {
  return { id: randomUUID(), entries: [], working: null, projectId: null }
}

/** A computer's conversation, a new one before anything was said. */
export function conversationOf(computerId: string): WriterConversation {
  const kept = useWriter.getState().conversations[computerId]
  if (kept !== undefined) return kept
  const conversation = newConversation()
  useWriter.setState((state) => ({
    conversations: { ...state.conversations, [computerId]: conversation },
  }))
  return conversation
}

/** Changes a computer's conversation. */
export function changeConversation(
  computerId: string,
  change: (conversation: WriterConversation) => Partial<WriterConversation>,
): void {
  // Kept first, for the change to be made to.
  conversationOf(computerId)
  useWriter.setState((state) => {
    const conversation = state.conversations[computerId]!
    return {
      conversations: {
        ...state.conversations,
        [computerId]: { ...conversation, ...change(conversation) },
      },
    }
  })
}

/** What the agent is doing in one of the phone's conversations, as the computer tells it. */
export function writerActivity(computerId: string, id: string, activity: ChatActivity): void {
  const conversation = useWriter.getState().conversations[computerId]
  if (conversation?.id !== id || conversation.working === null) return
  changeConversation(computerId, () => ({ working: activity }))
}

/** The card being talked about: the last one, unless it went to the queue. */
export function openCard(conversation: WriterConversation): WriterCard | null {
  const last = conversation.entries.findLast((entry) => entry.kind === 'card')
  return last?.kind === 'card' && last.card.queued === null ? last.card : null
}
