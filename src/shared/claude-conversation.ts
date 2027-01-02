/**
 * Claude Code's conversation as a chat view shows it: what each of its rows
 * and tools is to the reader, and what Claude Code takes for an answer to
 * something it asks.
 */
import {
  isPlanMode,
  type AlwaysAllowed,
  type AnsweredQuestions,
  type AskCard,
  type AskedQuestion,
  type ChatViewAnswer,
  type ChatViewAsk,
  type ChatViewItem,
  type ChatViewRow,
  type ChatViewToolResult,
  type ChatViewToolUse,
  type SubagentInfo,
  type Todo,
  type ToolCall,
  type ToolPart,
} from './chat-view'
import {
  commandParts,
  exitIn,
  type Fields,
  fieldsOf,
  firstLine,
  foundPage,
  inputPart,
  itemsOf,
  lineCount,
  listOf,
  outputParts,
  pictured,
  plain,
  type PlanCall,
  printed,
  searchParts,
  subjectOf,
  textOf,
  todoList,
  todoOf,
  toolName,
  unanswered,
  unsaidParts,
  type ShellLanguage,
} from './conversation-parts'

/** What `<tag>` holds in `text`, trimmed; `null` where there is none. */
function tagged(text: string, tag: string): string | null {
  const start = text.indexOf(`<${tag}>`)
  const end = text.indexOf(`</${tag}>`, start)
  return start === -1 || end === -1 ? null : text.slice(start + tag.length + 2, end).trim()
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
/** What it tells the model after that, which a summary may have taken over from the one before it. */
const SUMMARY_END = '\nIf you need specific details from before compaction '
/** What Claude Code adds for the model to a message, or to that row. */
const REMINDERS = /<system-reminder>[\s\S]*?<\/system-reminder>/g

/** Whether a row is the summary Claude Code writes after compacting a conversation. */
export function isClaudeCompaction({ role, text }: Pick<ChatViewRow, 'role' | 'text'>): boolean {
  return role === 'user' && text.trimStart().startsWith(SUMMARY_START)
}

/** The summary in that row, without what Claude Code tells the model around it. */
function summaryIn(row: string): string {
  const end = row.indexOf(SUMMARY_END)
  const [first = '', ...rest] = (end === -1 ? row : row.slice(0, end)).split('\n')
  const summary = rest.join('\n').replace(REMINDERS, '').trim()
  return summary.replace(/^Summary:\s*/, '') || first.slice(SUMMARY_START.length).trim()
}

/** How the row starts by which Claude is told that something ended which went on in the background: during a turn with a reminder, which only it is told. */
const TASK_ENDED = /^(<system-reminder>(?:(?!<\/system-reminder>)[\s\S])*)?<task-notification>/

/** How a background subagent ended, as reported in a `<task-notification>` row. */
interface BackgroundOutcome {
  answer?: string
  state?: 'done' | 'failed' | 'stopped'
  ended?: number
  toolCalls?: number
  tokens?: number
  durationMs?: number
}

function numberIn(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim())
  return undefined
}

/** What Claude was told of background subagents once they ended, by the calls that started them. */
function backgroundOutcomes(rows: readonly ChatViewRow[]): ReadonlyMap<string, BackgroundOutcome> {
  const outcomes = new Map<string, BackgroundOutcome>()
  for (const { role, text, at } of rows) {
    if (role !== 'user' || !TASK_ENDED.test(text.trimStart())) continue
    const useId = tagged(text, 'tool-use-id')
    if (useId === null || useId === '') continue
    const [head = ''] = text.split('<summary>', 1)
    const state = ENDS[tagged(head, 'status') ?? '']
    const [, rawAnswer] = /<result>([\s\S]*)<\/result>/.exec(text) ?? []
    const usage = /<usage>([\s\S]*?)<\/usage>/.exec(text)?.[1] ?? ''
    const tokens = numberIn(tagged(usage, 'total_tokens'))
    const toolCalls = numberIn(tagged(usage, 'tool_uses'))
    const durationMs = numberIn(tagged(usage, 'duration_ms'))
    const prev = outcomes.get(useId)
    outcomes.set(useId, {
      ...prev,
      ...(rawAnswer !== undefined && { answer: rawAnswer.trim() }),
      ...(state !== undefined && { state }),
      ...(at !== undefined && { ended: at }),
      ...(toolCalls !== undefined && { toolCalls }),
      ...(tokens !== undefined && { tokens }),
      ...(durationMs !== undefined && { durationMs }),
    })
  }
  return outcomes
}

/** How something in the background ended, by what Claude Code calls that. */
const ENDS: Readonly<Record<string, 'done' | 'failed' | 'stopped' | undefined>> = {
  completed: 'done',
  failed: 'failed',
  killed: 'stopped',
  stopped: 'stopped',
}

/** Whether a tool call launches a subagent. */
function isSubagentCall(name: string): boolean {
  return name === 'Agent' || name === 'Task'
}

/** What Claude was told of something in the background, which it calls by what that is for. */
function backgroundItem(
  id: string,
  text: string,
  callOf: (use: string | null) => ToolCall | null,
): ChatViewItem | null {
  // What comes after its summary can have the same tags in it.
  const [head = ''] = text.split('<summary>', 1)
  const state = ENDS[tagged(head, 'status') ?? '']
  if (state !== undefined) {
    const call = callOf(tagged(head, 'tool-use-id'))
    // Subagents update their own card in place instead of printing a separate trailing row.
    if (call !== null && isSubagentCall(call.name)) return null
    return { kind: 'background', id, state, call, text: '' }
  }
  const news = tagged(text, 'event')
  if (news !== null) return { kind: 'background', id, state: 'running', call: null, text: news }
  const summary = tagged(text, 'summary')
  return summary === null ? null : { kind: 'note', id, text: summary }
}

/** What a row of the user's side is; `null` for one that shows nothing. */
function userItem(
  id: string,
  text: string,
  callOf: (use: string | null) => ToolCall | null,
): ChatViewItem | null {
  const start = text.trimStart()
  if (STOPPED.test(start.trimEnd())) return { kind: 'stopped', id }
  if (start.startsWith(SUMMARY_START)) return { kind: 'compacted', id, summary: summaryIn(start) }
  if (start.startsWith('<command-')) {
    const command = [tagged(start, 'command-name'), tagged(start, 'command-args')]
    return { kind: 'message', id, text: command.filter(Boolean).join(' ') }
  }
  if (start.startsWith('<bash-input>')) {
    return { kind: 'message', id, text: `! ${tagged(start, 'bash-input') ?? ''}` }
  }
  if (/^<(?:bash|local-command)-std(?:out|err)>/.test(start)) {
    const output = ['bash-stdout', 'bash-stderr', 'local-command-stdout', 'local-command-stderr']
      .map((tag) => plain(tagged(start, tag) ?? '').trim())
      .filter(Boolean)
      .join('\n')
    return output === '' ? null : { kind: 'output', id, text: output }
  }
  const [isTask, reminder] = TASK_ENDED.exec(start) ?? []
  if (isTask !== undefined) {
    return reminder === undefined ? backgroundItem(id, start, callOf) : null
  }
  // What Claude Code adds for the model, and what it wraps a long paste in.
  const message = text
    .replace(REMINDERS, '')
    .replace(/<pasted_content(?: [^>]*)?>\n?([\s\S]*?)\n?<\/pasted_content>/g, '$1')
    .trim()
  return message === '' ? null : { kind: 'message', id, text: message }
}

/** How what came of a call starts that the user said no to, or stopped before they had answered. */
const REJECTED =
  /^The user doesn't want to (?:proceed with this tool use|take this action right now)\./
/** What Claude Code tells the model of such a call, with what the user said they want instead after it. */
const REJECTED_WITH =
  "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). To tell you how to proceed, the user said:\n"

/** The plan Claude asks to go by; `null` for any other call, and for one that went wrong, which is a call as all are. */
function planOf(
  { name, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
): PlanCall | null {
  if (name !== 'ExitPlanMode') return null
  // The user may have edited it before they approved it.
  const text = textOf(fieldsOf(result?.result).plan) || textOf(fieldsOf(input).plan)
  if (result?.isError === false) {
    return { text, approved: true, ...(isPlanMode(result.mode) && { mode: result.mode }) }
  }
  return result === null || REJECTED.test(result.text) ? { text, approved: false } : null
}

/** What Claude asks the user, as it wrote that; empty while it has yet to. */
function questionsIn(input: Fields): AskedQuestion[] {
  return listOf(input.questions).map(({ question, header, options, multiSelect }) => ({
    question: textOf(question),
    header: textOf(header),
    options: listOf(options).map(({ label, description, preview }) => ({
      label: textOf(label),
      description: textOf(description),
      preview: textOf(preview) || null,
    })),
    several: multiSelect === true,
  }))
}

/** The questions Claude asks; `null` for any other call, and for one that went wrong, which is a call as all are. */
function questionsOf(
  { name, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
): AnsweredQuestions | null {
  const questions = name === 'AskUserQuestion' ? questionsIn(fieldsOf(input)) : []
  if (questions.length === 0) return null
  if (result === null) return { questions, answers: null }
  if (result.isError) return REJECTED.test(result.text) ? unanswered(questions) : null
  const answers = fieldsOf(fieldsOf(result.result).answers)
  return { questions, answers: questions.map(({ question }) => textOf(answers[question])) }
}

/** What Claude Code says itself, where the user would rather talk about the questions than answer them. */
const ITS_OWN_WORDS = /^The user (?:wants to clarify|has indicated)\b/

/** What the user said of a call they turned down. */
function wordsOf(_use: ChatViewToolUse, { isError, text }: ChatViewToolResult): string {
  const words = isError && text.startsWith(REJECTED_WITH) ? text.slice(REJECTED_WITH.length) : ''
  return ITS_OWN_WORDS.test(words) ? '' : words
}

/**
 * The conversation of `rows`: what the user and Claude wrote, and in between
 * the tool calls Claude made one after the other, each with what came of it.
 * While `busy`, a call nothing came of yet runs.
 */
export function claudeItems(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[] {
  const outcomes = backgroundOutcomes(rows)
  const uses = new Map(rows.flatMap((row) => row.uses ?? []).map((use) => [use.id, use]))
  const callOf = (id: string | null) => {
    const use = id === null ? undefined : uses.get(id)
    return use === undefined ? null : toolCall(use, null, false)
  }
  const readTask = taskReader()
  return itemsOf(rows, {
    message: (id, text) => userItem(id, text, callOf),
    calls: (use, result) => {
      // Not before it says what it asks.
      if (use.name === 'AskUserQuestion' && result === null) return []
      const call = toolCall(use, result, busy, outcomes.get(use.id))
      return [TASK_TOOLS.has(use.name) ? { ...call, ...readTask(use, result) } : call]
    },
    plan: planOf,
    questions: questionsOf,
    words: wordsOf,
  })
}

/** The tools by which Claude keeps what it means to do, one thing at a time. */
const TASK_TOOLS = new Set(['TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList'])

/**
 * Reads the calls of those tools, in the order they were made: what each is
 * about, and, as what there is to see of it, all that Claude means to do, as
 * far as the calls up to then tell. A thing none of them names goes by its
 * number.
 */
function taskReader(): (
  use: ChatViewToolUse,
  result: ChatViewToolResult | null,
) => Partial<ToolCall> {
  let known: ReadonlyMap<string, Todo> = new Map()
  return ({ name, input }, result) => {
    const given = fieldsOf(input)
    const { task: record, tasks, success } = fieldsOf(result?.result)
    if (result !== null && (result.isError || success === false || record === null)) {
      return { subject: '', status: 'failed', parts: outputParts(toldBy(result), true) }
    }
    const task = fieldsOf(record)
    const id = textOf(given.taskId) || textOf(task.id)
    const before = known.get(id) ?? { text: '', status: 'open' }
    const text = textOf(given.subject) || textOf(task.subject) || before.text
    const status = given.status ?? task.status
    let all = new Map(known)
    if (name === 'TaskList') {
      all = new Map(
        listOf(tasks).map((each) => [textOf(each.id), todoOf(each.subject, each.status)]),
      )
    } else if (status === 'deleted') all.delete(id)
    else {
      // What comes once all is done is a list of its own.
      if (name === 'TaskCreate' && [...known.values()].every((each) => each.status === 'done')) {
        all.clear()
      }
      all.set(id, status === undefined ? { ...before, text } : todoOf(text, status))
    }
    if (result !== null) known = all
    const todos = [...all].map(([number, todo]) => ({ ...todo, text: todo.text || `#${number}` }))
    return { subject: firstLine(text), parts: todoList(todos).parts }
  }
}

function concreteModel(...candidates: string[]): string | undefined {
  for (const candidate of candidates) {
    const trimmed = candidate.trim()
    if (trimmed !== '' && trimmed !== 'inherit' && trimmed !== 'default') return trimmed
  }
  return undefined
}

function subagentMeta(
  use: ChatViewToolUse,
  input: Fields,
  result: ChatViewToolResult | null,
  outcome?: BackgroundOutcome,
): { subagent?: SubagentInfo; isAsync: boolean } {
  if (!isSubagentCall(use.name)) return { isAsync: false }
  const record = fieldsOf(result?.result)
  const resultText = result?.text ?? ''
  const isAsync =
    record.isAsync === true ||
    record.status === 'async_launched' ||
    /^Async agent launched\b/.test(resultText)
  const id =
    textOf(record.agentId) || /\bagentId:\s*([A-Za-z0-9_-]+)/.exec(resultText)?.[1] || undefined
  const type = textOf(input.subagent_type) || textOf(record.agentType) || undefined
  const model = concreteModel(
    textOf(record.resolvedModel),
    textOf(record.model),
    textOf(input.model),
  )
  const background =
    input.run_in_background === true || input.run_in_background === 'true' || isAsync || undefined
  const toolCalls = outcome?.toolCalls ?? numberIn(record.totalToolUseCount)
  const tokens = outcome?.tokens ?? numberIn(record.totalTokens)
  const stopped = outcome?.state === 'stopped' || undefined
  const subagent: SubagentInfo = {
    ...(id !== undefined && { id }),
    ...(type !== undefined && { type }),
    ...(model !== undefined && { model }),
    ...(background === true && { background }),
    ...(toolCalls !== undefined && { toolCalls }),
    ...(tokens !== undefined && { tokens }),
    ...(stopped === true && { stopped }),
  }
  return { subagent: Object.keys(subagent).length > 0 ? subagent : undefined, isAsync }
}

/** A tool call, with what came of it, if anything did yet, and what a subagent that went on in the background reported. */
export function toolCall(
  use: ChatViewToolUse,
  result: ChatViewToolResult | null,
  busy: boolean,
  outcome?: BackgroundOutcome | string,
): ToolCall {
  const resolved: BackgroundOutcome | undefined =
    typeof outcome === 'string' ? { answer: outcome } : outcome
  const input = fieldsOf(use.input)
  const file = textOf(input.file_path) || textOf(input.notebook_path) || null
  const question = textOf(listOf(input.questions)[0]?.question)
  const shell = textOf(input.command) === '' ? undefined : SHELLS[use.name]
  const { subagent, isAsync } = subagentMeta(use, input, result, resolved)
  const status: ToolCall['status'] =
    result === null
      ? busy
        ? 'running'
        : 'done'
      : result.isError
        ? 'failed'
        : isAsync
          ? resolved?.state !== undefined || resolved?.answer !== undefined
            ? resolved.state === 'failed'
              ? 'failed'
              : 'done'
            : busy
              ? 'running'
              : 'done'
          : 'done'
  const began = result?.began ?? use.began
  const recordDuration = numberIn(fieldsOf(result?.result).totalDurationMs)
  const ended =
    status === 'running'
      ? undefined
      : isAsync
        ? (resolved?.ended ??
          (began !== undefined && resolved?.durationMs !== undefined
            ? began + resolved.durationMs
            : undefined))
        : (result?.ended ??
          use.ended ??
          (began !== undefined && recordDuration !== undefined
            ? began + recordDuration
            : undefined))
  return {
    id: use.id,
    name: toolName(use.name),
    subject: firstLine(file ?? (question || subjectOf(input))),
    file,
    lines: result === null || result.isError ? null : changedLines(use.name, input, result),
    status,
    parts:
      shell !== undefined
        ? commandCallParts(shell, input, result)
        : [...givenParts(use.name, input, result), ...gotParts(use.name, result, resolved)],
    ...pictured(result?.pictures),
    ...(subagent !== undefined && { subagent }),
    ...(began !== undefined && { began }),
    ...(ended !== undefined && { ended }),
    ...(use.name === 'TodoWrite' &&
      result?.isError !== true &&
      todoList(listOf(input.todos).map((todo) => todoOf(todo.content, todo.status)))),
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
    const added = name === 'Write' ? lineCount(textOf(input.content)) : 0
    return added === 0 ? null : { added, removed: 0 }
  }
  const count = (sign: string) => lines.filter((line) => line.startsWith(sign)).length
  return { added: count('+'), removed: count('-') }
}

/** What there is to see of what a tool was given. */
function givenParts(name: string, input: Fields, result: ChatViewToolResult | null): ToolPart[] {
  const path = textOf(input.file_path)
  switch (name) {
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
    case 'ExitPlanMode':
      return textOf(input.plan) === '' ? [] : [{ kind: 'prose', text: textOf(input.plan) }]
    case 'Agent':
    case 'Task':
      return [{ kind: 'prose', text: textOf(input.prompt) }]
    case 'AskUserQuestion':
    case 'TodoWrite':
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
const SILENT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'TodoWrite'])

/** Where Claude Code keeps a picture an MCP server gave back, which it says after each. */
const PICTURE_NOTE = /^\[Image: source: .*\]\n?/gm
/** What it adds for the model to a file it read, whose own lines each start with a number. */
const READ_NOTE = /^<system-reminder>[\s\S]*?<\/system-reminder>\n*/gm

/** What a tool says went wrong with how it was called, or else what it gave back. */
function toldBy({ text }: ChatViewToolResult): string {
  return tagged(text, 'tool_use_error') ?? text
}

/** The shells of the tools that run a command, which is not all that `Monitor` can watch. */
const SHELLS: Readonly<Record<string, ShellLanguage | undefined>> = {
  Bash: 'sh',
  PowerShell: 'ps1',
  Monitor: 'sh',
}

/** What there is to see of a command, with what came of it, if anything did yet. */
function commandCallParts(
  language: ShellLanguage,
  input: Fields,
  result: ChatViewToolResult | null,
): ToolPart[] {
  const told = result === null ? '' : toldBy(result)
  const { output, exit } = exitIn(told, /^Exit code (\d+)(?:\n|$)/)
  const text = output.trim() === '(Bash completed with no output)' ? '' : output
  const failed = result?.isError === true
  return commandParts(input, language, text, failed, exit)
}

/** What a subagent answered that Claude waited for. */
function waitedAnswer({ text, result }: ChatViewToolResult): string {
  const { content, status } = fieldsOf(result)
  if (Array.isArray(content)) return printed(content)
  // Of one that goes on in the background it says how Claude is to go on.
  return status === undefined ? text : ''
}

/** What a search found, and what the model said of it that searched. */
function foundParts({ text, result }: ChatViewToolResult): ToolPart[] {
  const { results } = fieldsOf(result)
  if (!Array.isArray(results)) return outputParts(text, false)
  const pages = results.flatMap((each) => listOf(fieldsOf(each).content))
  const says = results.map(textOf).filter(Boolean).join('\n\n')
  return searchParts(
    pages.map(({ title, url }) => foundPage(title, url)),
    // The words that a provider which cannot search says it would search for.
    says.replace(/<search_query>[\s\S]*?<\/search_query>/g, ''),
  )
}

/** What there is to see of what came of a tool call. */
function gotParts(
  name: string,
  result: ChatViewToolResult | null,
  outcome?: BackgroundOutcome,
): ToolPart[] {
  if (result === null || (SILENT_TOOLS.has(name) && !result.isError)) return []
  if (isSubagentCall(name) && !result.isError) {
    const text = plain(outcome?.answer ?? waitedAnswer(result)).trim()
    if (text === '') return []
    return outcome?.state === 'failed'
      ? [{ kind: 'output', text, failed: true }]
      : [{ kind: 'prose', text }]
  }
  if (name === 'WebSearch' && !result.isError) return foundParts(result)
  const told = toldBy(result)
  const itsOwn = name === 'Read' ? told.replace(READ_NOTE, '') : told
  const text = plain(result.pictures ? itsOwn.replace(PICTURE_NOTE, '') : itsOwn).trimEnd()
  // What a skill says is for Claude, to whom it is given.
  if (text === '' || (name === 'Skill' && /^Launching skill: .*$/.test(text))) return []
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

/** What Claude Code asks, as the chat view shows it. */
export function claudeAskCard(ask: ChatViewAsk): AskCard {
  if (ask.tool === 'AskUserQuestion') {
    const questions = questionsIn(ask.input)
    if (questions.length > 0) return { kind: 'questions', questions }
  }
  if (ask.tool === 'ExitPlanMode' && textOf(ask.input.plan) !== '') {
    return {
      kind: 'plan',
      plan: textOf(ask.input.plan),
      // What its terminal most likely offers, until that was read (see `ChatViewContent.offered`).
      modes: [ask.skips === true ? 'bypassPermissions' : 'auto', 'default'],
      edited: ask.edited,
      edits: claudePlanFile(ask) !== null,
      stops: true,
      takesWords: true,
    }
  }
  const call = toolCall({ id: String(ask.id), name: ask.tool, input: ask.input }, null, false)
  return {
    kind: 'approval',
    calls: [{ ...call, parts: [...call.parts, ...unsaidParts(call, ask.input)] }],
    always: alwaysAllowed(ask.suggestions),
  }
}

/** The file Claude Code keeps the plan in that it asks about, and reads it from again; `null` where it names none. */
export function claudePlanFile({
  tool,
  input,
}: Pick<ChatViewAsk, 'tool' | 'input'>): string | null {
  return tool === 'ExitPlanMode' ? textOf(input.planFilePath) || null : null
}

/**
 * The decision of a `PermissionRequest` hook that gives Claude Code the
 * user's answer to `ask`. Saying no stops the turn, as it does in the
 * terminal.
 */
export function claudeDecision(
  ask: Pick<ChatViewAsk, 'tool' | 'input' | 'suggestions' | 'edited'>,
  answer: ChatViewAnswer,
): unknown {
  return {
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision: answer.allow ? allowed(ask, answer) : { behavior: 'deny', interrupt: true },
    },
  }
}

/** What the hook gives Claude Code where the user says something in place of an answer, such as what to change in its plan, as it has that from its terminal: Claude goes on with that. */
export function claudeWords(words: string): unknown {
  return {
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision: { behavior: 'deny', message: `${REJECTED_WITH}${words}` },
    },
  }
}

function allowed(
  ask: Pick<ChatViewAsk, 'tool' | 'input' | 'suggestions' | 'edited'>,
  answer: Extract<ChatViewAnswer, { allow: true }>,
): unknown {
  if (answer.answers !== undefined) {
    return { behavior: 'allow', updatedInput: { ...ask.input, answers: answer.answers } }
  }
  if (ask.tool === 'ExitPlanMode') {
    const { mode } = answer
    return {
      behavior: 'allow',
      // Without it, this is no answer to a plan.
      updatedInput: { ...ask.input, ...(ask.edited !== undefined && { plan: ask.edited }) },
      ...(mode !== undefined && {
        updatedPermissions: [{ type: 'setMode', mode, destination: 'session' }],
      }),
    }
  }
  return {
    behavior: 'allow',
    ...(answer.always === true && { updatedPermissions: ask.suggestions }),
  }
}
