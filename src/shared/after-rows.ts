import { ROWS_ALONE, type ChatViewContent, type ChatViewEvent } from './chat-view'

/**
 * What comes after the rows of a conversation: what the agent thinks, writes
 * and calls, each until it is among the rows, and the messages that wait to
 * be read.
 */
export interface AfterRows extends Pick<
  ChatViewContent,
  'thought' | 'calls' | 'queued' | 'retractable'
> {
  /** The answer being written, by what it goes by until then, such as the row it is to be. */
  answer: { key: string; text: string } | null
}

/** What a chat view was told of that last, and how many answers it was told of. */
export interface ToldAfterRows extends AfterRows {
  answers: number
}

export const NOTHING_AFTER_ROWS: ToldAfterRows = { ...ROWS_ALONE, answers: 0 }

type AfterRowsEvent = Extract<ChatViewEvent, { type: 'thought' | 'answer' | 'calls' | 'queued' }>

/** What there is to tell of a text of which `told` was told: from where on it is another, and how it goes on there. */
function news(told: string, text: string): { from: number; text: string } {
  const most = Math.min(told.length, text.length)
  let from = text.startsWith(told) ? most : 0
  while (from < most && told[from] === text[from]) from += 1
  return { from, text: text.slice(from) }
}

function isSame(one: unknown, other: unknown): boolean {
  return JSON.stringify(one) === JSON.stringify(other)
}

/** What a chat view has yet to be told of what comes after the rows, once it was told `told`, which is brought up to date. */
export function eventsAfterRows(
  told: ToldAfterRows,
  { thought, answer, calls, queued, retractable }: AfterRows,
): AfterRowsEvent[] {
  const events: AfterRowsEvent[] = []
  const thinks = told.thought?.id === thought?.id ? told.thought : null
  if (thought === null) {
    if (told.thought !== null) events.push({ type: 'thought', id: null, from: 0, text: '' })
  } else if (thinks?.text !== thought.text || thinks.ended !== thought.ended) {
    events.push({ type: 'thought', ...thought, ...news(thinks?.text ?? '', thought.text) })
  }
  const writes = told.answer?.key === answer?.key ? told.answer : null
  if (answer === null) {
    if (told.answer !== null) events.push({ type: 'answer', id: null, from: 0, text: '' })
  } else if (writes?.text !== answer.text) {
    if (writes === null) told.answers += 1
    events.push({ type: 'answer', id: told.answers, ...news(writes?.text ?? '', answer.text) })
  }
  if (!isSame(told.calls, calls)) events.push({ type: 'calls', uses: [...calls] })
  if (!isSame(told.queued, queued) || told.retractable !== retractable) {
    events.push({ type: 'queued', texts: [...queued], retractable })
  }
  Object.assign(told, { thought, answer, calls, queued, retractable })
  return events
}
