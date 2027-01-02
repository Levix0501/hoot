/**
 * What the agents' conversations have in common as a chat view shows them
 * (see `claudeItems`, `codexItems`, `openCodeItems` and `piItems`): reading
 * what an agent keeps, whose shape is its own, and putting its rows together.
 */
import type {
  AnsweredQuestions,
  AskedQuestion,
  ChatViewItem,
  ChatViewRow,
  ChatViewToolResult,
  ChatViewToolUse,
  FoundPage,
  PlanMode,
  Todo,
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

/** A sequence for the terminal, such as one that colors what comes after it. */
// oxlint-disable-next-line no-control-regex
const SEQUENCE = /\x1b\[[0-9;?<=>]*[ -/]*[@-~]/g

/** What a terminal would show of `text`: without the sequences that color it. */
export function plain(text: string): string {
  return text.replace(SEQUENCE, '')
}

/** What a terminal would show of `text`, with the sequences that color it, which the chat view reads (see `coloredPieces`). */
export function colored(text: string): string {
  return text.replace(SEQUENCE, (sequence) => (/^.\[[\d;]*m$/.test(sequence) ? sequence : ''))
}

/** The most of what a tool printed that a chat view is given: its start and its end. */
const MAX_OUTPUT = 20_000
/** What stands for the middle of one that is longer. */
export const CUT = '\n…\n'
/** The longest text of a changed file, or of what changed in it, that a chat view is given. */
export const MAX_CHANGE = 200_000

/** What a tool printed, as much of it as a chat view is given. */
export function shortened(output: string): string {
  const half = MAX_OUTPUT / 2
  return output.length <= MAX_OUTPUT
    ? output
    : `${output.slice(0, half)}${CUT}${output.slice(-half)}`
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

/** The fields of a tool's input that say what it is called for, the first there is: a command sooner than what that is for. */
const SUBJECTS = [
  'command',
  'description',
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

/** A text or a name in JSON, and a field with its value: a text, or something without parts of its own. */
const TEXT = '"[^"\\\\]*(?:\\\\.[^"\\\\]*)*"'
const FIELD = new RegExp(
  `\\s*[{,]\\s*(${TEXT})\\s*:\\s*(?:(${TEXT})|[^\\s"{[,}][^,}]*(?=[,}]))`,
  'gy',
)

/** The texts that are whole in what is written of a tool's input, as JSON, up to the first list or object in it. */
export function writtenInput(json: string): Record<string, string> {
  const input: Record<string, string> = {}
  try {
    for (const [, name = '', text] of json.matchAll(FIELD)) {
      if (text !== undefined) input[JSON.parse(name)] = JSON.parse(text)
    }
  } catch {
    // The model wrote what is no JSON.
  }
  return input
}

/** A tool's name as people read it: an MCP server's says which server it is of. */
export function toolName(name: string): string {
  const [prefix, server, ...rest] = name.split('__')
  return prefix === 'mcp' && server !== undefined && rest.length > 0
    ? `${server}: ${rest.join('__')}`
    : name
}

/** A tool's input, or some of it, as it is. */
export function inputPart(input: Fields): ToolPart {
  return { kind: 'input', input }
}

/** How many lines a text has, one without an end like the others. */
export function lineCount(text: string): number {
  const lines = text.replace(/\n$/, '')
  return lines === '' ? 0 : lines.split('\n').length
}

/** The lines of a file that is all new; `null` for one without any. */
export function newLines(text: string): ToolCall['lines'] {
  const added = lineCount(text)
  return added === 0 ? null : { added, removed: 0 }
}

/** What a tool printed, as a part of its call, if it did. */
export function outputParts(output: unknown, failed: boolean): ToolPart[] {
  const text = plain(textOf(output)).trimEnd()
  return text === '' ? [] : [{ kind: 'output', text, failed }]
}

/** A text without what an agent's tool adds to it for the model of what the command ended with, and that. */
export function exitIn(
  output: string,
  /** What it adds, with that in its first group. */
  note: RegExp,
): { output: string; exit: number | null } {
  const [added, exit] = note.exec(output) ?? []
  return exit === undefined
    ? { output, exit: null }
    : { output: output.replace(added!, ''), exit: Number(exit) }
}

/** Which language the shell of a command goes by. */
export type ShellLanguage = 'sh' | 'ps1'

/**
 * A command, with what the agent says it is for, if its tool was given that
 * too, and what came of it: what it printed, in its colors, and what it ended
 * with, where that says it failed.
 */
export function commandParts(
  { command, description }: Fields,
  language: ShellLanguage,
  output: unknown,
  failed: boolean,
  exit: number | null = null,
): ToolPart[] {
  const text = colored(textOf(output)).trimEnd()
  const given = textOf(command)
  const purpose = textOf(description)
  return [
    ...(given === ''
      ? []
      : [
          {
            kind: 'command' as const,
            text: given,
            language,
            ...(purpose.trim() !== '' && { purpose }),
          },
        ]),
    ...(plain(text) === '' && (exit === null || exit === 0)
      ? []
      : [
          {
            kind: 'output' as const,
            text: plain(text) === '' ? '' : text,
            failed,
            ...(exit !== null && exit !== 0 && { exit }),
          },
        ]),
  ]
}

/** What an answer to a question comes to: some of what it offers, and what the user wrote themselves; empty for nothing. */
export interface PickedAnswer {
  labels: readonly string[]
  own: string
}

/** An answer as the agents take it: what the user picked in the order it is offered, and after it what they wrote. */
export function answerText(
  { options }: Pick<AskedQuestion, 'options'>,
  { labels, own }: PickedAnswer,
): string {
  const picked = options.map(({ label }) => label).filter((label) => labels.includes(label))
  return [...picked, own.trim()].filter(Boolean).join(', ')
}

/** What such an answer was made of. */
export function pickedIn(
  { options, several }: Pick<AskedQuestion, 'options' | 'several'>,
  answer: string,
): PickedAnswer {
  const labels: string[] = []
  let own = answer
  for (const { label } of options) {
    if (own !== label && !(several && own.startsWith(`${label}, `))) continue
    labels.push(label)
    own = own.slice(label.length + 2)
  }
  return { labels, own }
}

/** Questions the user gave no answer to. */
export function unanswered(questions: readonly AskedQuestion[]): AnsweredQuestions {
  return { questions, answers: questions.map(() => '') }
}

/** The most of what a page says that is told of one a search found. */
const MAX_EXCERPT = 600

/** A page a search found, with some of what it says, if that is told. */
export function foundPage(title: unknown, address: unknown, excerpt: unknown = ''): FoundPage {
  return {
    title: textOf(title).trim(),
    address: textOf(address),
    excerpt: textOf(excerpt).trim().slice(0, MAX_EXCERPT),
  }
}

/** What a search came to, as what there is to see of it: the pages it found, each once, and what else it says; that it found none only where it says nothing. */
export function searchParts(found: readonly FoundPage[], says: string): ToolPart[] {
  const pages = found.filter(({ address }) => /^https?:/.test(address) && URL.canParse(address))
  const once = [...new Map(pages.map((page) => [page.address, page])).values()]
  const text = says.trim()
  return [
    ...(once.length === 0 && text !== '' ? [] : [{ kind: 'pages' as const, pages: once }]),
    ...(text === '' ? [] : [{ kind: 'prose' as const, text }]),
  ]
}

/** What is told of so many pictures a tool gave back: their number, where there are any. */
export function pictured(count: unknown): { pictures?: number } {
  return typeof count === 'number' && count > 0 ? { pictures: count } : {}
}

/** How many lines `after` has that `before` has not, and the other way round, each in its place. */
export function changedLines(before: string, after: string): { added: number; removed: number } {
  const [old, now] = [before, after].map((text) => (text === '' ? [] : text.split('\n'))) as [
    string[],
    string[],
  ]
  while (old.length > 0 && now.length > 0 && old.at(-1) === now.at(-1)) {
    old.pop()
    now.pop()
  }
  let start = 0
  while (start < old.length && start < now.length && old[start] === now[start]) start += 1
  const [gone, come] = [old.slice(start), now.slice(start)]
  // The most lines the two have in common, one after the other; not worked out of very many.
  let common = Array.from({ length: come.length + 1 }, () => 0)
  if (gone.length * come.length <= 1_000_000) {
    for (const line of gone) {
      const next = [0]
      come.forEach((other, at) => {
        next.push(line === other ? common[at]! + 1 : Math.max(common[at + 1]!, next[at]!))
      })
      common = next
    }
  }
  return { added: come.length - common.at(-1)!, removed: gone.length - common.at(-1)! }
}

/** What a tool did to a file: the places it changed, as they were and as they are. */
export interface FileEdits {
  path: string
  added: number
  removed: number
  places: { before: string; after: string }[]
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

/** The file that is at `path` until a change took it to `movedTo`, if to anywhere, as a call that is about it has it. */
export function changedFile(
  path: string,
  movedTo: string,
  status: ToolCall['status'],
): Pick<ToolCall, 'subject' | 'file'> {
  return movedTo === ''
    ? { subject: path, file: path }
    : { subject: `${path} → ${movedTo}`, file: status === 'done' ? movedTo : path }
}

/** What a tool did to a file, as a call of its own. */
export function changeCall(id: string, change: FileChange, status: ToolCall['status']): ToolCall {
  const { path, movedTo, type, added, removed, diff } = change
  const patch = `--- a/${path}\n+++ b/${movedTo || path}\n${diff.replace(/\n?$/, '\n')}`
  return {
    id,
    name: type === 'add' ? 'Write' : type === 'delete' ? 'Delete' : 'Edit',
    ...changedFile(path, movedTo, status),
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
 * What a tool did to files at once, by what it did to each: the call `id`,
 * which has `parts` to see besides, such as why it failed. Of a single file
 * it is no more than that.
 */
export function callOfChanges(
  id: string,
  changes: readonly ToolCall[],
  parts: readonly ToolPart[] = [],
): ToolCall[] {
  const [first, ...others] = changes
  if (first === undefined) return []
  if (others.length === 0) return [{ ...first, id, parts: [...first.parts, ...parts] }]
  const lines = changes.flatMap((change) => change.lines ?? [])
  return [
    {
      id,
      name: changes.every(({ name }) => name === first.name) ? first.name : 'Edit',
      subject: changes.map(({ subject }) => subject).join(', '),
      file: null,
      lines:
        lines.length === 0
          ? null
          : {
              added: lines.reduce((sum, { added }) => sum + added, 0),
              removed: lines.reduce((sum, { removed }) => sum + removed, 0),
            },
      status: first.status,
      parts: [...parts],
      changes: changes.map((change, index) => ({ ...change, id: `${id}/${index}` })),
    },
  ]
}

/** What a call does to each file, where it changes several at once, or else the call itself. */
export function perFile(call: ToolCall): readonly ToolCall[] {
  return call.changes ?? [call]
}

/** How something to do stands, by the agents' words for it; what has none is open. */
const TODO_STATUS: Readonly<Record<string, Todo['status'] | undefined>> = {
  in_progress: 'now',
  inProgress: 'now',
  completed: 'done',
  cancelled: 'dropped',
}

/** One thing an agent means to do, by its own word for how that stands. */
export function todoOf(text: unknown, status: unknown): Todo {
  return { text: textOf(text).trim(), status: TODO_STATUS[textOf(status)] ?? 'open' }
}

/** All that an agent means to do, as what there is to see of a call that says so, which is about what it is at. */
export function todoList(todos: Todo[]): Pick<ToolCall, 'subject' | 'parts'> {
  const now = todos.find(({ status }) => status === 'now')
  return {
    subject: firstLine(now?.text ?? ''),
    parts: todos.length === 0 ? [] : [{ kind: 'todos', todos }],
  }
}

/**
 * What a call is to do beyond what its line and its parts say, such as the
 * folder it searches: all of it is in sight for the user who is to allow it.
 */
export function unsaidParts({ subject, file, parts }: ToolCall, input: Fields): ToolPart[] {
  const said = new Set<unknown>([subject, file])
  for (const part of parts) {
    if (part.kind === 'input') return []
    if (part.kind === 'edit') said.add(part.before).add(part.after)
    if (part.kind === 'command') said.add(part.purpose)
    if ('text' in part) said.add(part.text)
  }
  const others = Object.entries(input).filter(
    ([name, value]) => name !== 'timeout' && value !== false && !said.has(value),
  )
  return others.length === 0 ? [] : [inputPart(Object.fromEntries(others))]
}

/** When something began, and when it was done, as far as that is known. */
function timesOf(began?: number, ended?: number): { began?: number; ended?: number } {
  return began === undefined ? {} : { began, ...(ended !== undefined && { ended }) }
}

/** A plan of an agent's, as its call has it. */
export interface PlanCall {
  text: string
  approved: boolean
  /** What the agent went on to do without asking, where that is known. */
  mode?: PlanMode
}

/** How an agent's rows are read. */
export interface RowReader {
  /** What a row of the user's side is; `null` for one that shows nothing. */
  message(id: string, text: string): ChatViewItem | null
  /** The calls a tool use shows as, with what came of it, if anything did yet. */
  calls(use: ChatViewToolUse, result: ChatViewToolResult | null): ToolCall[]
  /** The plan a tool use has for the user to approve, which shows by itself; `null` for any other. */
  plan?(use: ChatViewToolUse, result: ChatViewToolResult | null): PlanCall | null
  /** The questions a tool use asks the user, which show by themselves too; `null` for any other. */
  questions?(use: ChatViewToolUse, result: ChatViewToolResult | null): AnsweredQuestions | null
  /** What the user said in place of an answer to what a tool use asks them, in their words; empty for nothing. */
  words?(use: ChatViewToolUse, result: ChatViewToolResult): string
}

/**
 * The conversation of `rows`: what the user and the agent wrote, and in
 * between the tool calls it made one after the other, each with what came of
 * it. One told again shows where it was first, as it was told last. What the
 * user said in place of an answer is a message of theirs.
 */
export function itemsOf(rows: readonly ChatViewRow[], reader: RowReader): ChatViewItem[] {
  const uses = new Map<string, ChatViewToolUse>()
  const results = new Map<string, ChatViewToolResult>()
  for (const row of rows) {
    for (const use of row.uses ?? []) uses.set(use.id, use)
    for (const result of row.results ?? []) results.set(result.id, result)
  }
  const items: ChatViewItem[] = []
  /** Adds an item; that the user stopped the agent, and how long that had worked, are one, whichever comes first. */
  const add = (item: ChatViewItem) => {
    const last = items.at(-1)
    if (item.kind === 'stopped' && last?.kind === 'ended') {
      items[items.length - 1] = { ...item, took: last.took }
    } else if (item.kind === 'ended' && last?.kind === 'stopped') last.took = item.took
    else items.push(item)
  }
  for (const row of rows) {
    const { id, role, text, level, detail = '', took = 0, uses: made = [] } = row
    switch (role) {
      case 'user': {
        const item = text === '' ? null : reader.message(id, text)
        const { at, rewinds } = row
        if (item?.kind === 'message') {
          add({ ...item, ...(at !== undefined && { at }), ...(rewinds === true && { rewinds }) })
        } else if (item !== null) add(item)
        break
      }
      case 'assistant':
        if (text.trim() !== '') items.push({ kind: 'prose', id, text })
        break
      case 'thought':
        if (text.trim() !== '') {
          items.push({
            kind: 'thought',
            id,
            text,
            status: 'done',
            ...timesOf(row.began, row.ended),
          })
        }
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
        add({ kind: 'stopped', id })
        break
      case 'ended':
        add({ kind: 'ended', id, took })
        break
      case 'compacted':
        items.push({ kind: 'compacted', id, summary: text })
        break
    }
    if (row.asked !== undefined) items.push({ kind: 'questions', id, ...row.asked })
    for (const { id: useId } of made) {
      const use = uses.get(useId)
      if (use === undefined) continue
      uses.delete(useId)
      const result = results.get(useId) ?? null
      const plan = reader.plan?.(use, result) ?? null
      const asked = plan === null ? (reader.questions?.(use, result) ?? null) : null
      const calls = plan === null && asked === null ? reader.calls(use, result) : []
      if (plan !== null) items.push({ kind: 'plan', id: useId, ...plan })
      if (asked !== null) items.push({ kind: 'questions', id: useId, ...asked })
      if (calls.length > 0) {
        // One that shows as several, as a script with the calls it made, was all of them at once.
        const { began = use.began, ended = use.ended } = result ?? use
        const first = calls[0]!
        if (first.began === undefined) {
          Object.assign(first, timesOf(began, first.status === 'running' ? undefined : ended))
        }
        const last = items.at(-1)
        if (last?.kind === 'calls') last.calls.push(...calls)
        else items.push({ kind: 'calls', id: useId, calls })
      }
      const words = result === null ? '' : (reader.words?.(use, result) ?? '')
      if (words !== '') items.push({ kind: 'message', id: `${useId}/words`, text: words })
    }
  }
  return items
}
