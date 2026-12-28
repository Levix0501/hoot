/**
 * Claude Code's conversation as a chat view shows it: what each of its rows
 * and tools is to the reader, and what Claude Code takes for an answer to
 * something it asks.
 */
import type {
  AlwaysAllowed,
  AskCard,
  AskedQuestion,
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewItem,
  ChatViewRow,
  ChatViewToolResult,
  ChatViewToolUse,
  ToolCall,
  ToolPart,
} from './chat-view'
import { issueMediaPathType } from './issue-media'

type Fields = Readonly<Record<string, unknown>>

function fieldsOf(value: unknown): Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : {}
}

function listOf(value: unknown): Fields[] {
  return Array.isArray(value) ? value.map(fieldsOf) : []
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** What `<tag>` holds in `text`, trimmed; `null` where there is none. */
function tagged(text: string, tag: string): string | null {
  const start = text.indexOf(`<${tag}>`)
  const end = text.indexOf(`</${tag}>`, start)
  return start === -1 || end === -1 ? null : text.slice(start + tag.length + 2, end).trim()
}

/** What a terminal would show of `text`: without the sequences that color it. */
function plain(text: string): string {
  // oxlint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;?<=>]*[ -/]*[@-~]/g, '')
}

/**
 * Whether Claude Code looks at the file at `path`, a whole path, as a picture
 * where a message names it (see `withPictures`).
 */
export function isClaudePicture(path: string): boolean {
  return (
    /\.(?:png|jpe?g|gif|webp)$/i.test(path) &&
    !path.includes('"') &&
    issueMediaPathType(path) !== null
  )
}

/**
 * A message with pictures Claude Code is to look at (see `isClaudePicture`),
 * named after its text as Claude Code reads them there: `@/me/shot.png`, in
 * quotes where the path has a space.
 */
export function withPictures(text: string, pictures: readonly string[]): string {
  const names = pictures.map((path) => (/\s/.test(path) ? `@"${path}"` : `@${path}`))
  return [...(text === '' ? [] : [text]), ...names].join(' ')
}

/** A file a message names at its end. */
const LAST_NAMED = /(?:^|\s)@(?:"([^"\n]+)"|([^\s"]+))$/

/** The pictures a message names after its text (see `withPictures`), and its text without them. */
export function picturesOf(message: string): { text: string; pictures: string[] } {
  const pictures: string[] = []
  let text = message
  for (;;) {
    const named = LAST_NAMED.exec(text)
    const path = named?.[1] ?? named?.[2] ?? ''
    if (named === null || !isClaudePicture(path)) return { text, pictures }
    pictures.unshift(path)
    text = text.slice(0, named.index)
  }
}

/**
 * Whether a text of Claude Code's input box names a picture pasted there,
 * which the box keeps only for as long as its text does.
 */
export function namesPastedPicture(text: string): boolean {
  return /\[Image #\d+\]/.test(text)
}

/** The row Claude Code writes as the user stops it. */
const STOPPED = /^\[Request interrupted by user(?: for tool use)?\]$/
/** How the row starts in which it sums up what came before, once that no longer fits. */
const SUMMARY_START =
  'This session is being continued from a previous conversation that ran out of context.'

/** What a row of the user's side is; `null` for one that shows nothing. */
function userItem(id: string, text: string): ChatViewItem | null {
  const start = text.trimStart()
  if (STOPPED.test(start.trimEnd())) return { kind: 'stopped', id }
  if (start.startsWith(SUMMARY_START)) return { kind: 'compacted', id, summary: start }
  if (start.startsWith('<command-')) {
    const command = [tagged(start, 'command-name'), tagged(start, 'command-args')]
    return { kind: 'message', id, text: command.filter(Boolean).join(' ') }
  }
  if (start.startsWith('<bash-input>')) {
    return { kind: 'message', id, text: `! ${tagged(start, 'bash-input') ?? ''}` }
  }
  if (/^<(?:bash|local-command)-std(?:out|err)>/.test(start)) {
    const printed = ['bash-stdout', 'bash-stderr', 'local-command-stdout', 'local-command-stderr']
      .map((tag) => plain(tagged(start, tag) ?? '').trim())
      .filter(Boolean)
      .join('\n')
    return printed === '' ? null : { kind: 'output', id, text: printed }
  }
  if (start.startsWith('<task-notification>')) {
    const summary = tagged(start, 'summary')
    return summary === null ? null : { kind: 'note', id, text: summary }
  }
  // What Claude Code adds for the model, and what it wraps a long paste in.
  const message = text
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<pasted_content(?: [^>]*)?>\n?([\s\S]*?)\n?<\/pasted_content>/g, '$1')
    .trim()
  return message === '' ? null : { kind: 'message', id, text: message }
}

/**
 * The conversation of `rows`: what the user and Claude wrote, and in between
 * the tool calls Claude made one after the other, each with what came of it.
 * While `busy`, a call nothing came of yet runs.
 */
export function claudeItems(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[] {
  const results = new Map<string, ChatViewToolResult>()
  for (const row of rows) for (const result of row.results ?? []) results.set(result.id, result)
  const items: ChatViewItem[] = []
  for (const row of rows) {
    if (row.role === 'user') {
      const item = row.text === '' ? null : userItem(row.id, row.text)
      if (item !== null) items.push(item)
      continue
    }
    if (row.role === 'notice') {
      items.push({ kind: 'note', id: row.id, text: plain(row.text) })
      continue
    }
    if (row.text.trim() !== '') items.push({ kind: 'prose', id: row.id, text: row.text })
    for (const use of row.uses ?? []) {
      const call = toolCall(use, results.get(use.id) ?? null, busy)
      const last = items.at(-1)
      if (last?.kind === 'calls') last.calls.push(call)
      else items.push({ kind: 'calls', id: use.id, calls: [call] })
    }
  }
  return items
}

/** A tool's name as people read it: an MCP server's says which server it is of. */
function toolName(name: string): string {
  const [prefix, server, ...rest] = name.split('__')
  return prefix === 'mcp' && server !== undefined && rest.length > 0
    ? `${server}: ${rest.join('__')}`
    : name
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

/** The first line of a text with something on it, without the marks of a heading. */
function firstLine(text: string): string {
  return text
    .trim()
    .split('\n', 1)[0]!
    .replace(/^#{1,6}\s+/, '')
    .trim()
}

/** A tool call, with what came of it, if anything did yet. */
export function toolCall(
  use: ChatViewToolUse,
  result: ChatViewToolResult | null,
  busy: boolean,
): ToolCall {
  const input = fieldsOf(use.input)
  const file = textOf(input.file_path) || textOf(input.notebook_path) || null
  const question = textOf(listOf(input.questions)[0]?.question)
  const subject = SUBJECTS.map((key) => textOf(input[key])).find((text) => text.trim() !== '')
  return {
    id: use.id,
    name: toolName(use.name),
    subject: firstLine(file ?? (question || subject) ?? ''),
    file,
    lines: result === null || result.isError ? null : changedLines(use.name, input, result),
    status: result === null ? (busy ? 'running' : 'done') : result.isError ? 'failed' : 'done',
    parts: [...givenParts(use.name, input, result), ...gotParts(use.name, result)],
  }
}

/** The places of a file a tool changed, as it recorded them. */
function hunksOf(result: ChatViewToolResult | null): { head: string; lines: string[] }[] {
  return listOf(fieldsOf(result?.result).structuredPatch).map((hunk) => ({
    head: `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
    lines: Array.isArray(hunk.lines) ? hunk.lines.map(textOf) : [],
  }))
}

/** What a tool did to a file, as a unified patch; `null` where it does not say. */
function patchOf(result: ChatViewToolResult | null, path: string): string | null {
  const hunks = hunksOf(result)
  if (hunks.length === 0) return null
  const lines = hunks.flatMap((hunk) => [hunk.head, ...hunk.lines])
  return [`--- a/${path}`, `+++ b/${path}`, ...lines, ''].join('\n')
}

/** The tools that change files. */
const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write'])

/** How many lines a tool added to a file and removed; `null` for one that changes none, or does not say. */
function changedLines(name: string, input: Fields, result: ChatViewToolResult): ToolCall['lines'] {
  if (!EDIT_TOOLS.has(name)) return null
  const lines = hunksOf(result).flatMap((hunk) => hunk.lines)
  // A new file is all there is to it.
  if (lines.length === 0) {
    const text = name === 'Write' ? textOf(input.content).replace(/\n$/, '') : ''
    return text === '' ? null : { added: text.split('\n').length, removed: 0 }
  }
  const count = (sign: string) => lines.filter((line) => line.startsWith(sign)).length
  return { added: count('+'), removed: count('-') }
}

/** A tool's input, or some of it, as it is. */
function inputPart(input: Fields): Extract<ToolPart, { kind: 'code' }> {
  return { kind: 'code', text: JSON.stringify(input, null, 2), name: 'input.json' }
}

/** What there is to see of what a tool was given. */
function givenParts(name: string, input: Fields, result: ChatViewToolResult | null): ToolPart[] {
  const record = fieldsOf(result?.result)
  const path = textOf(input.file_path)
  switch (name) {
    case 'Bash':
      return [{ kind: 'code', text: textOf(input.command), name: 'command.sh' }]
    case 'PowerShell':
      return [{ kind: 'code', text: textOf(input.command), name: 'command.ps1' }]
    case 'Edit':
    case 'MultiEdit': {
      const patch = patchOf(result, path)
      if (patch !== null) return [{ kind: 'patch', patch }]
      return (name === 'Edit' ? [input] : listOf(input.edits)).map((edit) => ({
        kind: 'edit',
        name: path,
        before: textOf(edit.old_string),
        after: textOf(edit.new_string),
      }))
    }
    case 'Write': {
      const patch = patchOf(result, path)
      if (patch !== null) return [{ kind: 'patch', patch }]
      return [{ kind: 'code', text: textOf(input.content), name: path }]
    }
    case 'NotebookEdit':
      return [{ kind: 'code', text: textOf(input.new_source), name: 'cell.py' }]
    case 'AskUserQuestion': {
      const answers = fieldsOf(record.answers)
      return [
        {
          kind: 'answers',
          answers: listOf(input.questions).map((entry) => ({
            question: textOf(entry.question),
            answer: textOf(answers[textOf(entry.question)]),
          })),
        },
      ]
    }
    case 'ExitPlanMode': {
      const plan = textOf(input.plan) || textOf(record.plan)
      return plan === '' ? [] : [{ kind: 'prose', text: plan }]
    }
    case 'Agent':
    case 'Task':
      return [{ kind: 'prose', text: textOf(input.prompt) }]
    case 'TodoWrite':
      return [
        {
          kind: 'prose',
          text: listOf(input.todos)
            .map((todo) => `- [${todo.status === 'completed' ? 'x' : ' '}] ${textOf(todo.content)}`)
            .join('\n'),
        },
      ]
    case 'Read':
    case 'Glob':
    case 'Grep':
    case 'WebFetch':
    case 'WebSearch':
    case 'Skill':
      return []
    default:
      return Object.keys(input).length === 0 ? [] : [inputPart(input)]
  }
}

/** The tools whose answer says no more than that they did what they were given. */
const SILENT_TOOLS = new Set([
  'Edit',
  'MultiEdit',
  'Write',
  'NotebookEdit',
  'AskUserQuestion',
  'ExitPlanMode',
  'TodoWrite',
])

/** What there is to see of what came of a tool call. */
function gotParts(name: string, result: ChatViewToolResult | null): ToolPart[] {
  if (result === null || (SILENT_TOOLS.has(name) && !result.isError)) return []
  const text = plain(tagged(result.text, 'tool_use_error') ?? result.text).trimEnd()
  if (text === '' || text === '(Bash completed with no output)') return []
  if ((name === 'Agent' || name === 'Task') && !result.isError) return [{ kind: 'prose', text }]
  return [{ kind: 'output', text, failed: result.isError }]
}

/** What to allow from now on, of what Claude Code suggests; `null` where it suggests none, or what Hoot cannot tell. */
function alwaysAllowed(suggestions: readonly unknown[]): AlwaysAllowed | null {
  const these: string[] = []
  let edits = false
  let session = true
  for (const suggestion of suggestions.map(fieldsOf)) {
    if (suggestion.destination !== 'session') session = false
    switch (suggestion.type) {
      case 'setMode':
        if (suggestion.mode !== 'acceptEdits') return null
        edits = true
        break
      case 'addRules':
        if (suggestion.behavior !== 'allow') return null
        for (const rule of listOf(suggestion.rules)) {
          these.push(textOf(rule.ruleContent) || toolName(textOf(rule.toolName)))
        }
        break
      case 'addDirectories':
        if (!Array.isArray(suggestion.directories)) return null
        these.push(...suggestion.directories.map(textOf))
        break
      default:
        return null
    }
  }
  if (edits && these.length === 0) return { kind: 'edits' }
  const named = [...new Set(these)].filter(Boolean)
  // Not one that takes in more than it can say.
  return edits || named.length === 0 ? null : { kind: 'these', these: named, session }
}

/**
 * What a call is to do beyond what its line and its parts say, such as the
 * folder it searches: all of it is in sight for the user who is to allow it.
 */
function unsaidParts({ subject, file, parts }: ToolCall, input: Fields): ToolPart[] {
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

/** What Claude Code asks, as the chat view shows it. */
export function claudeAskCard(ask: ChatViewAsk): AskCard {
  if (ask.tool === 'AskUserQuestion') {
    const questions = listOf(ask.input.questions).map((entry): AskedQuestion => ({
      question: textOf(entry.question),
      header: textOf(entry.header),
      options: listOf(entry.options).map((option) => ({
        label: textOf(option.label),
        description: textOf(option.description),
        preview: textOf(option.preview) || null,
      })),
      several: entry.multiSelect === true,
    }))
    if (questions.length > 0) return { kind: 'questions', questions }
  }
  if (ask.tool === 'ExitPlanMode' && textOf(ask.input.plan) !== '') {
    return { kind: 'plan', plan: textOf(ask.input.plan) }
  }
  const call = toolCall({ id: String(ask.id), name: ask.tool, input: ask.input }, null, false)
  return {
    kind: 'approval',
    call: { ...call, parts: [...call.parts, ...unsaidParts(call, ask.input)] },
    always: alwaysAllowed(ask.suggestions),
  }
}

/**
 * The decision of a `PermissionRequest` hook that gives Claude Code the
 * user's answer to `ask`. Saying no stops the turn, as it does in the
 * terminal. A plan is approved into the mode the terminal's own first choice
 * is where the session may skip permissions (`skips`): into skipping them.
 */
export function claudeDecision(
  ask: Pick<ChatViewAsk, 'tool' | 'input' | 'suggestions'>,
  answer: ChatViewAnswer,
  skips: boolean,
): unknown {
  return {
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision: answer.allow ? allowed(ask, answer, skips) : { behavior: 'deny', interrupt: true },
    },
  }
}

function allowed(
  ask: Pick<ChatViewAsk, 'tool' | 'input' | 'suggestions'>,
  answer: Extract<ChatViewAnswer, { allow: true }>,
  skips: boolean,
): unknown {
  if (answer.answers !== undefined) {
    return { behavior: 'allow', updatedInput: { ...ask.input, answers: answer.answers } }
  }
  if (ask.tool === 'ExitPlanMode') {
    return {
      behavior: 'allow',
      updatedInput: ask.input,
      ...(skips && {
        updatedPermissions: [
          { type: 'setMode', mode: 'bypassPermissions', destination: 'session' },
        ],
      }),
    }
  }
  return {
    behavior: 'allow',
    ...(answer.always === true && { updatedPermissions: ask.suggestions }),
  }
}
