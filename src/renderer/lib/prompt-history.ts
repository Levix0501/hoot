import type { ChatViewItem } from '../../shared/chat-view'
import {
  shownChat,
  waitingMessages,
  type ChatView,
  type Rewind,
  type SendingMessage,
} from '../store/chat-view-store'
import { CHAT_READERS } from './chat-readers'

/** A message the session composer can put back in the box. */
export interface PromptHistoryEntry {
  id: string
  text: string
}

/** What an Up or Down press needs to know before it walks history. */
export interface PromptHistoryMove {
  browsing: boolean
  key: string
  alone: boolean
  collapsed: boolean
  /** Caret at the start of the document, or the field is empty. */
  atStart: boolean
  onFirstLine: boolean
  onLastLine: boolean
  disabled: boolean
}

/** Keeps a message that has text, unless it repeats the one before it. */
function keep(entries: PromptHistoryEntry[], id: string, text: string): void {
  if (text.trim() === '') return
  if (entries.at(-1)?.text === text) return
  entries.push({ id, text })
}

/** The user's messages in `items`, oldest first. */
function messagesOf(items: readonly ChatViewItem[]): PromptHistoryEntry[] {
  const entries: PromptHistoryEntry[] = []
  for (const item of items) {
    if (item.kind === 'message') keep(entries, item.id, item.text)
  }
  return entries
}

/**
 * Those of `sending` that the conversation does not already have: the last
 * messages there can be the first of these, told before they left the way.
 */
function stillOnWay(
  conversation: readonly PromptHistoryEntry[],
  sending: readonly SendingMessage[],
): readonly SendingMessage[] {
  let skip = 0
  while (
    skip < sending.length &&
    skip < conversation.length &&
    conversation[conversation.length - sending.length + skip]?.text === sending[skip]?.text
  ) {
    skip += 1
  }
  return sending.slice(skip)
}

/**
 * The messages of a session that Up and Down walk, oldest first: those in the
 * shown conversation, then those still on their way, then those the agent has
 * yet to read.
 */
export function promptHistory(view: ChatView, rewind?: Rewind): PromptHistoryEntry[] {
  const shown = shownChat(view, rewind)
  const tool = shown.tool ?? shown.starting?.tool ?? null
  if (tool === null) return []
  const busy = shown.content.turn !== null
  const conversation = messagesOf(CHAT_READERS[tool].items(shown.content.rows ?? [], busy))
  const entries = [...conversation]
  for (const { id, text } of stillOnWay(conversation, shown.sending)) {
    keep(entries, `sending:${id}`, text)
  }
  for (const [index, text] of queuedTexts(shown).entries()) {
    keep(entries, `queued:${index}:${text}`, text)
  }
  return entries
}

/** Queued messages the chat still shows, without those being taken back. */
function queuedTexts(view: ChatView): string[] {
  const waiting = waitingMessages(view)
  const later = view.sending.filter(({ waits }) => waits).length
  return waiting.slice(0, waiting.length - later).map(({ text }) => text)
}

/**
 * Where `recalled` is in `entries`. The id can change when a message on its
 * way, or one queued, takes its place in the conversation, so a missing id
 * looks for the same text, the latest such first.
 */
export function recalledAt(
  entries: readonly PromptHistoryEntry[],
  recalled: PromptHistoryEntry,
): number {
  const byId = entries.findIndex((entry) => entry.id === recalled.id)
  if (byId !== -1) return byId
  for (let at = entries.length - 1; at >= 0; at -= 1) {
    if (entries[at]!.text === recalled.text) return at
  }
  return -1
}

/**
 * Whether Up or Down should walk history, rather than move the caret. Menus
 * and ask keys are decided before this.
 */
export function canMovePromptHistory({
  browsing,
  key,
  alone,
  collapsed,
  atStart,
  onFirstLine,
  onLastLine,
  disabled,
}: PromptHistoryMove): boolean {
  if (disabled || !alone || !collapsed) return false
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return false
  if (!browsing) return key === 'ArrowUp' && atStart
  return key === 'ArrowUp' ? onFirstLine : onLastLine
}

/**
 * Where history goes from `at` (`null` while the draft is shown). `null` is
 * the draft again; a number is that entry.
 */
export function stepPromptHistory(
  at: number | null,
  count: number,
  key: 'ArrowUp' | 'ArrowDown',
): number | null {
  if (count === 0) return null
  if (at === null) return key === 'ArrowUp' ? count - 1 : null
  if (key === 'ArrowUp') return Math.max(0, at - 1)
  return at + 1 < count ? at + 1 : null
}
