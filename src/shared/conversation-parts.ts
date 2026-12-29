/**
 * What the agents' conversations have in common as a chat view shows them
 * (see `claudeItems`, `codexItems`, `openCodeItems` and `piItems`): reading
 * what an agent keeps, whose shape is its own, and putting its rows together.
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

/** The most of what a tool printed that a chat view is given: its start and its end. */
const MAX_OUTPUT = 20_000
/** The longest text of a changed file, or of what changed in it, that a chat view is given. */
export const MAX_CHANGE = 200_000

/** What a tool printed, as much of it as a chat view is given. */
export function shortened(output: string): string {
  const half = MAX_OUTPUT / 2
  return output.length <= MAX_OUTPUT
    ? output
    : `${output.slice(0, half)}\n…\n${output.slice(-half)}`
}

/** What a tool gave back, as text. */
export function printed(content: unknown): string {
  return listOf(content)
    .map(({ text }) => textOf(text))
    .filter(Boolean)
    .join('\n')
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

/** A tool's name as people read it: an MCP server's says which server it is of. */
export function toolName(name: string): string {
  const [prefix, server, ...rest] = name.split('__')
  return prefix === 'mcp' && server !== undefined && rest.length > 0
    ? `${server}: ${rest.join('__')}`
    : name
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

/** What a tool printed, as a part of its call, if it did. */
export function outputParts(output: unknown, failed: boolean): ToolPart[] {
  const text = plain(textOf(output)).trimEnd()
  return text === '' ? [] : [{ kind: 'output', text, failed }]
}

/** What is told of so many pictures a tool gave back: their number, where there are any. */
export function pictured(count: unknown): { pictures?: number } {
  return typeof count === 'number' && count > 0 ? { pictures: count } : {}
}

/** What a tool did to a file, or is to. */
export interface FileChange {
  path: string
  /** Where the file went; empty where it stayed. */
  movedTo: string
  type: 'add' | 'delete' | 'update'
  /** How many lines it added to the file, and removed. */
  added: number
  removed: number
  /** The file's text where it is new or gone, else the places that changed, as a unified patch has them; empty where that is too long. */
  diff: string
}

/** The changes a row tells of, as they were put in it. */
export function changesIn(value: unknown): FileChange[] {
  return Array.isArray(value) ? (value as FileChange[]) : []
}

/** What a tool did to a file, as a call of its own. */
export function changeCall(id: string, change: FileChange, status: ToolCall['status']): ToolCall {
  const { path, movedTo, type, added, removed, diff } = change
  const patch = `--- a/${path}\n+++ b/${movedTo || path}\n${diff.replace(/\n?$/, '\n')}`
  return {
    id,
    name: type === 'add' ? 'Write' : type === 'delete' ? 'Delete' : 'Edit',
    subject: movedTo === '' ? path : `${path} → ${movedTo}`,
    file: path,
    lines: status === 'failed' ? null : { added, removed },
    status,
    parts:
      diff === ''
        ? []
        : type === 'update'
          ? [{ kind: 'patch', patch }]
          : [{ kind: 'code', text: diff, name: path }],
  }
}

/**
 * What a call is to do beyond what its line and its parts say, such as the
 * folder it searches: all of it is in sight for the user who is to allow it.
 */
export function unsaidParts({ subject, file, parts }: ToolCall, input: Fields): ToolPart[] {
  const said = new Set<unknown>([subject, file])
  for (const part of parts) {
    if (part.kind === 'edit') said.add(part.before).add(part.after)
    if (part.kind === 'code' || part.kind === 'prose') said.add(part.text)
  }
  if (said.has(inputPart(input).text)) return []
  const others = Object.entries(input).filter(
    ([name, value]) => name !== 'timeout' && value !== false && !said.has(value),
  )
  return others.length === 0 ? [] : [inputPart(Object.fromEntries(others))]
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
  for (const { id, role, text, level, detail = '', uses: made = [] } of rows) {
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
        items.push(
          level === undefined
            ? { kind: 'note', id, text: plain(text) }
            : { kind: 'notice', id, level, text: plain(text), detail: plain(detail) },
        )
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
