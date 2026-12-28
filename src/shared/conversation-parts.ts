/**
 * What the agents' conversations have in common as a chat view shows them
 * (see `claudeItems` and `codexItems`): reading what an agent keeps, whose
 * shape is its own, and putting its rows together.
 */
import type {
  ChatViewItem,
  ChatViewRow,
  ChatViewToolResult,
  ChatViewToolUse,
  ToolCall,
  ToolPart,
} from './chat-view'

export type Fields = Readonly<Record<string, unknown>>

export function fieldsOf(value: unknown): Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : {}
}

export function listOf(value: unknown): Fields[] {
  return Array.isArray(value) ? value.map(fieldsOf) : []
}

export function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** What a terminal would show of `text`: without the sequences that color it. */
export function plain(text: string): string {
  // oxlint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;?<=>]*[ -/]*[@-~]/g, '')
}

/** The first line of a text with something on it, without the marks of a heading. */
export function firstLine(text: string): string {
  return text
    .trim()
    .split('\n', 1)[0]!
    .replace(/^#{1,6}\s+/, '')
    .trim()
}

/** The fields of a tool's input that say what it is called for, the first there is. */
const SUBJECTS = [
  'description',
  'command',
  'file_path',
  'notebook_path',
  'pattern',
  'query',
  'url',
  'skill',
  'subject',
  'title',
  'name',
  'path',
  'prompt',
  'plan',
]

/** What a tool is called for, by its input; empty where that does not say. */
export function subjectOf(input: Fields): string {
  return SUBJECTS.map((key) => textOf(input[key])).find((text) => text.trim() !== '') ?? ''
}

/** A tool's input, or some of it, as it is. */
export function inputPart(input: Fields): Extract<ToolPart, { kind: 'code' }> {
  return { kind: 'code', text: JSON.stringify(input, null, 2), name: 'input.json' }
}

/** How many lines a text has, one without an end like the others. */
export function lineCount(text: string): number {
  const lines = text.replace(/\n$/, '')
  return lines === '' ? 0 : lines.split('\n').length
}

/** How an agent's rows are read. */
export interface RowReader {
  /** What a row of the user's side is; `null` for one that shows nothing. */
  message(id: string, text: string): ChatViewItem | null
  /** The calls a tool use shows as, with what came of it, if anything did yet. */
  calls(use: ChatViewToolUse, result: ChatViewToolResult | null): ToolCall[]
}

/**
 * The conversation of `rows`: what the user and the agent wrote, and in
 * between the tool calls it made one after the other, each with what came of
 * it. One told again shows where it was first, as it was told last.
 */
export function itemsOf(rows: readonly ChatViewRow[], reader: RowReader): ChatViewItem[] {
  const uses = new Map<string, ChatViewToolUse>()
  const results = new Map<string, ChatViewToolResult>()
  for (const row of rows) {
    for (const use of row.uses ?? []) uses.set(use.id, use)
    for (const result of row.results ?? []) results.set(result.id, result)
  }
  const items: ChatViewItem[] = []
  for (const { id, role, text, uses: made = [] } of rows) {
    switch (role) {
      case 'user': {
        const item = text === '' ? null : reader.message(id, text)
        if (item !== null) items.push(item)
        break
      }
      case 'assistant':
        if (text.trim() !== '') items.push({ kind: 'prose', id, text })
        break
      case 'notice':
        items.push({ kind: 'note', id, text: plain(text) })
        break
      case 'output':
        items.push({ kind: 'output', id, text: plain(text).trimEnd() })
        break
      case 'stopped':
        items.push({ kind: 'stopped', id })
        break
      case 'compacted':
        items.push({ kind: 'compacted', id, summary: text })
        break
    }
    for (const { id: useId } of made) {
      const use = uses.get(useId)
      if (use === undefined) continue
      uses.delete(useId)
      const calls = reader.calls(use, results.get(useId) ?? null)
      if (calls.length === 0) continue
      const last = items.at(-1)
      if (last?.kind === 'calls') last.calls.push(...calls)
      else items.push({ kind: 'calls', id: useId, calls })
    }
  }
  return items
}
