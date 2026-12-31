/**
 * DeepSeek Harness's conversation as a chat view shows it: the rows Hoot's
 * session program (see src/acp) makes of what the harness tells, what those
 * rows and what the harness asks are to the reader, and what the harness
 * takes for an answer.
 */
import type {
  AnsweredQuestions,
  AskCard,
  AskedQuestion,
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewItem,
  ChatViewRow,
  ChatViewToolResult,
  ChatViewToolUse,
  FoundPage,
  ToolCall,
  ToolPart,
} from './chat-view'
import {
  callOfChanges,
  changedFile,
  commandParts,
  exitIn,
  type Fields,
  fieldsOf,
  firstLine,
  foundPage,
  inputPart,
  itemsOf,
  listOf,
  MAX_CHANGE,
  newLines,
  outputParts,
  perFile,
  pickedIn,
  pictured,
  plain,
  type PlanCall,
  printed,
  searchParts,
  type ShellLanguage,
  shortened,
  subjectOf,
  textOf,
  todoList,
  todoOf,
  toolName,
  unanswered,
  unsaidParts,
} from './conversation-parts'

/** Something that happened in a conversation, as the harness keeps it. */
export interface DeepSeekEvent {
  type: string
  data: unknown
  /** When it happened, in milliseconds since the Unix epoch. */
  time: number
  /** For a message, whether the conversation can go back to before it. */
  rewinds?: boolean
}

/** What a tool did to a file: the places it changed, as they were and as they are. */
interface FileEdits {
  path: string
  added: number
  removed: number
  places: { before: string; after: string }[]
}

/** What the harness tells the model of work that ended on its own, which the user is told too. */
const ENDED_WORK = new Set(['tool-jobs', 'subagent-settled'])

/** What a tool was given, without texts longer than a chat view takes. */
function givenTo(written: unknown): Fields {
  let given: unknown
  try {
    given = JSON.parse(textOf(written))
  } catch {
    // The model wrote no JSON; the tool says so.
    return {}
  }
  return Object.fromEntries(
    Object.entries(fieldsOf(given)).map(([name, value]) => [
      name,
      typeof value === 'string' && value.length > MAX_CHANGE ? '' : value,
    ]),
  )
}

/** How many lines `after` has that `before` has not, and the other way round, each in its place. */
function changedLines(before: string, after: string): { added: number; removed: number } {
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

/** What a tool did to each file, by the places it recorded. */
function editsOf(meta: unknown): FileEdits[] {
  const files = new Map<string, FileEdits>()
  for (const { path, oldText, newText } of listOf(fieldsOf(meta).diffs)) {
    const name = textOf(path)
    const [before, after] = [textOf(oldText), textOf(newText)]
    const file = files.get(name) ?? { path: name, added: 0, removed: 0, places: [] }
    files.set(name, file)
    const { added, removed } = changedLines(before, after)
    file.added += added
    file.removed += removed
    if (before.length + after.length <= MAX_CHANGE) file.places.push({ before, after })
  }
  return [...files.values()]
}

/** What a search came to: the pages it found, and what it says besides. */
interface Found {
  pages: FoundPage[]
  says: string
}

/** What a tool recorded besides what it tells the model, as far as a chat view shows that; `null` for none. */
function recordOf(meta: unknown): { edits: FileEdits[] } | { found: Found } | null {
  const { sources, answer } = fieldsOf(meta)
  if (Array.isArray(sources)) {
    const pages = listOf(sources).map(({ title, url, snippet }) => foundPage(title, url, snippet))
    return { found: { pages, says: shortened(textOf(answer)) } }
  }
  const edits = editsOf(meta)
  return edits.length === 0 ? null : { edits }
}

/** The row that says what went wrong; none where that is not said. */
export function errorRow(id: string, text: string): ChatViewRow[] {
  return textRow(id, 'notice', text).map((row) => ({ ...row, level: 'error' }))
}

/** Why a turn ended, where there is something to say of it. */
function endRow(id: string, reason: Fields): ChatViewRow[] {
  switch (reason.kind) {
    // The harness was gone before the turn was over.
    case 'interrupted':
    case 'aborted':
      return [{ id, role: 'stopped', text: '' }]
    case 'error':
      return errorRow(id, textOf(fieldsOf(reason.error).message) || 'Error')
    case 'max-tokens':
      return errorRow(id, 'The response reached the output token limit.')
    default:
      return []
  }
}

/** The row of a text; none for one without any. */
function textRow(id: string, role: ChatViewRow['role'], text: string): ChatViewRow[] {
  return text.trim() === '' ? [] : [{ id, role, text }]
}

/** The rows of something that happened in a conversation; none for what shows nothing. */
export function deepSeekRows({ type, data, time: at, rewinds }: DeepSeekEvent): ChatViewRow[] {
  const event = fieldsOf(data)
  switch (type) {
    case 'user/message': {
      const { kind, summary } = fieldsOf(event.source)
      const id = textOf(event.id)
      if (kind === 'user') {
        return textRow(id, 'user', printed(event.content)).map((row) => ({
          ...row,
          at,
          ...(rewinds && { rewinds }),
        }))
      }
      return ENDED_WORK.has(textOf(kind)) ? textRow(id, 'notice', textOf(summary)) : []
    }
    case 'assistant/message': {
      const { id, content } = fieldsOf(event.message)
      const written = (kind: string) =>
        listOf(content)
          .filter((block) => block.type === kind)
          .map(({ text }) => textOf(text))
          .join('\n\n')
      return [
        ...textRow(`${textOf(id)}/thought`, 'thought', written('reasoning')),
        ...textRow(textOf(id), 'assistant', written('text')),
      ]
    }
    case 'tool/call': {
      const id = textOf(event.callId)
      const use = { id, name: textOf(event.name), input: givenTo(event.arguments) }
      return [{ id: `${id}/call`, role: 'assistant', text: '', uses: [use] }]
    }
    case 'tool/result': {
      const { toolCallId, content, isError } = fieldsOf(event.message)
      const id = textOf(toolCallId)
      const record = recordOf(event.meta)
      const result: ChatViewToolResult = {
        id,
        text: shortened(plain(printed(content))),
        isError: isError === true,
        ...pictured(listOf(content).filter((block) => block.type === 'image').length),
        ...(record !== null && { result: record }),
      }
      return [{ id: `${id}/result`, role: 'user', text: '', results: [result] }]
    }
    case 'command/run': {
      const line = `/${textOf(event.name)}${textOf(event.args)}`
      return textRow(textOf(event.commandId), 'user', line).map((row) => ({ ...row, at }))
    }
    case 'command/done': {
      const [id, text] = [`${textOf(event.commandId)}/done`, textOf(event.text)]
      return event.kind === 'error' ? errorRow(id, text) : textRow(id, 'output', text)
    }
    case 'compaction/summary':
      return [{ id: textOf(event.compactionId), role: 'compacted', text: printed(event.summary) }]
    case 'turn/end':
      return endRow(`turn:${String(event.turn)}`, fieldsOf(event.reason))
    default:
      return []
  }
}

/**
 * The conversation of `rows`: what the user and the harness wrote, and in
 * between the tool calls it made one after the other, each with what came of
 * it. While `busy`, a call nothing came of yet runs.
 */
export function deepSeekItems(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[] {
  return itemsOf(rows, {
    message: (id, text) => ({ kind: 'message', id, text }),
    calls: (use, result) => callsOf(use, result, busy),
    plan: planOf,
    questions: questionsOf,
    words: ({ name }, { isError, text }) =>
      name === 'exit_plan_mode' && isError ? (KEEPS_PLANNING.exec(text)?.[1]?.trim() ?? '') : '',
  })
}

/** How what came of a plan starts that the user wants changed, with what they said of it. */
const KEEPS_PLANNING = /The user chose to keep planning(?:; their feedback: ([\s\S]*))?/

/** The plan the harness asks to go by; `null` for any other call, and for one that went wrong, which is a call as all are. */
function planOf(
  { name, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
): PlanCall | null {
  if (name !== 'exit_plan_mode') return null
  const text = textOf(fieldsOf(input).plan)
  if (result?.isError !== true) return { text, approved: result !== null }
  return KEEPS_PLANNING.test(result.text) ? { text, approved: false } : null
}

/** What the harness asks the user, by what its tool is given, or by what it asks with that. */
function questionsIn(input: Fields): AskedQuestion[] {
  return listOf(input.questions).map(
    ({ question, detail, header, options, multiSelect, current }) => ({
      question: [textOf(question), textOf(detail)].filter(Boolean).join('\n\n'),
      header: textOf(header),
      options: listOf(options).map(({ label, description }) => ({
        label: textOf(label),
        description: textOf(description),
        preview: null,
      })),
      several: multiSelect === true,
      ...(typeof current === 'string' && { current }),
    }),
  )
}

/** What comes of questions the user put away, by Hoot's own plugin, or stopped the harness at. */
const PUT_AWAY = /\bThe user did not answer\b|\bwas (?:aborted|interrupted)\b/

/** The questions the harness asks; `null` for any other call, and for one that went wrong, which is a call as all are. */
function questionsOf(
  { name, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
): AnsweredQuestions | null {
  const given = fieldsOf(input)
  const questions = name === 'ask_user_question' ? questionsIn(given) : []
  if (questions.length === 0) return null
  if (result === null) return { questions, answers: null }
  if (result.isError) return PUT_AWAY.test(result.text) ? unanswered(questions) : null
  const answers = new Map(listOf(givenTo(result.text).answers).map((answer) => [answer.id, answer]))
  return {
    questions,
    answers: listOf(given.questions).map(({ id }) => {
      const { selected, custom } = answers.get(id) ?? {}
      const said = [...(Array.isArray(selected) ? selected : []), custom].map(textOf)
      return said.filter(Boolean).join(', ')
    }),
  }
}

/** What came of a call for each file it changed, as `deepSeekRows` put it there. */
function editsIn(result: ChatViewToolResult | null): FileEdits[] {
  const { edits } = fieldsOf(result?.result)
  return Array.isArray(edits) ? (edits as FileEdits[]) : []
}

/** What came of a search, as `deepSeekRows` put it there; nothing for one that failed. */
function foundIn(result: ChatViewToolResult | null): Partial<ToolCall> {
  const { found } = fieldsOf(result?.result)
  if (found === undefined) return {}
  const { pages, says } = found as Found
  return { parts: searchParts(pages, says) }
}

/** What there is to see of the places changed in a file. */
function editedFile({
  path,
  added,
  removed,
  places,
}: FileEdits): Pick<ToolCall, 'file' | 'lines' | 'parts'> {
  return {
    file: path,
    lines: { added, removed },
    parts: places.map((place) => ({ kind: 'edit', name: path, ...place })),
  }
}

/** What a patch is to do to each file, in the form the model writes it. */
function patchedFiles(
  patch: string,
): { kind: string; path: string; movedTo: string; text: string }[] {
  return patch
    .split(/^\*\*\* (?=(?:Add|Update|Delete) File: )/m)
    .slice(1)
    .map((part) => {
      const [head = '', ...lines] = part.split('\n').filter((line) => line !== '*** End Patch')
      const [, kind = '', path = ''] = /^(\w+) File: (.*)$/.exec(head) ?? []
      const [, movedTo = ''] = /^\*\*\* Move to: (.*)$/.exec(lines[0] ?? '') ?? []
      const rest = movedTo === '' ? lines : lines.slice(1)
      const text = kind === 'Add' ? rest.map((line) => line.slice(1)) : rest
      return { kind, path: path.trim(), movedTo: movedTo.trim(), text: text.join('\n') }
    })
}

/** What the harness adds to what a command printed, where that did not end well. */
const WENT_WRONG =
  /\[(?:exit code: (?!0\])|killed by signal: |timed out after |stopped: )[^\]\n]*\]\s*$/

/** What the harness says of a page around what is on it. */
const FETCH_NOTES =
  /^Fetched \S+ \(HTTP \d+\)\n\n(?:External web content follows\..*\n\n)?|\n\n\(Content truncated\. .*\)$/g

/** A text as code, colored by the name of its file; none for one without any. */
function codeParts(text: unknown, name: string): ToolPart[] {
  return textOf(text) === '' ? [] : [{ kind: 'code', text: textOf(text), name }]
}

/** What the harness has before the lines of a file for the model, and after them. */
const READ_NOTES =
  /^<path>.*<\/path>\n<type>file<\/type>\n<content>\n|\n*\((?:End of file|(?:Output capped\. )?Showing lines) .*\)\n<\/content>$/g

/** What a call shows as. */
function callsOf(
  { id, name: tool, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
  busy: boolean,
): ToolCall[] {
  const given = fieldsOf(input)
  const text = result === null || result.text === '(no output)' ? '' : result.text
  const isCommand = tool === 'bash' || tool === 'pwsh'
  const failed = result?.isError === true || (isCommand && WENT_WRONG.test(text))
  const output = outputParts(text, failed)
  const command = (language: ShellLanguage) => {
    const { output: said, exit } = exitIn(text, /\n*\[exit code: (\d+)\]\s*$/)
    return commandParts(given, language, said, failed, exit)
  }
  const status = failed ? 'failed' : result === null && busy ? 'running' : 'done'
  const make = (name: string, subject: unknown, more: Partial<ToolCall> = {}): ToolCall[] => [
    {
      id,
      name,
      subject: firstLine(textOf(subject)),
      file: null,
      lines: null,
      status,
      parts: output,
      ...pictured(result?.pictures),
      ...more,
    },
  ]
  const file = textOf(given.file_path) || null
  switch (tool) {
    case 'bash':
      return make('Bash', given.command, { parts: command('sh') })
    case 'pwsh':
      return make('PowerShell', given.command, { parts: command('ps1') })
    case 'read':
      return make('Read', file, {
        file,
        parts: failed ? output : outputParts(text.replace(READ_NOTES, ''), false),
      })
    case 'read_image':
      return make('View image', file, { file, parts: failed ? output : [] })
    case 'glob':
      return make('Glob', given.pattern)
    case 'grep':
      return make('Grep', given.pattern)
    case 'web_search': {
      const queries = Array.isArray(given.queries) ? given.queries.map(textOf) : []
      return make('Web search', queries.join(', '), foundIn(result))
    }
    case 'web_fetch':
      return make('WebFetch', given.url, {
        parts: outputParts(text.replace(FETCH_NOTES, ''), failed),
      })
    case 'skill':
      return make('Skill', given.name)
    case 'edit':
    case 'write': {
      const [edits] = editsIn(result)
      const wrong = failed ? output : []
      if (edits !== undefined) {
        return make('Edit', edits.path, {
          ...editedFile(edits),
          parts: [...editedFile(edits).parts, ...wrong],
        })
      }
      if (tool === 'write') {
        return make('Write', file, {
          file,
          lines: result === null || failed ? null : newLines(textOf(given.content)),
          parts: [...codeParts(given.content, file ?? ''), ...wrong],
        })
      }
      const [before, after] = [textOf(given.old_string), textOf(given.new_string)]
      const edit: ToolPart[] =
        before === after ? [] : [{ kind: 'edit', name: file ?? '', before, after }]
      return make('Edit', file, { file, parts: [...edit, ...wrong] })
    }
    case 'apply_patch': {
      const files = patchedFiles(textOf(given.input))
      if (files.length === 0)
        return make('Edit', '', { parts: [...codeParts(given.input, 'changes.patch'), ...output] })
      const edits = editsIn(result)
      // The harness names them by their whole paths, the model often from the session's folder on.
      const editsOfFile = (name: string) =>
        edits.find(
          ({ path }) =>
            path === name ||
            (/[\\/]/.test(path.slice(0, -name.length).slice(-1)) && path.endsWith(name)),
        )
      const changes = files.flatMap(({ kind, path, movedTo, text: change }) => {
        const done = result !== null && !failed
        const edited = editsOfFile(movedTo || path) ?? editsOfFile(path)
        const more: Partial<ToolCall> =
          kind === 'Add'
            ? { lines: done ? newLines(change) : null, parts: codeParts(change, path) }
            : kind === 'Delete'
              ? { parts: [] }
              : edited === undefined
                ? { parts: codeParts(change, 'changes.patch') }
                : editedFile(edited)
        const name = kind === 'Add' ? 'Write' : kind === 'Delete' ? 'Delete' : 'Edit'
        const { subject, file: at } = changedFile(path, movedTo, status)
        return make(name, subject, { file: at, ...more })
      })
      return callOfChanges(id, changes, failed ? output : [])
    }
    case 'todo_write': {
      const todos = listOf(given.todos).map((todo) => todoOf(todo.content, todo.status))
      return make('TodoWrite', '', failed ? {} : todoList(todos))
    }
    // What the call gives back of one is meant for the model; how it went comes later.
    case 'subagent':
    case 'subagent_fork':
      return make('Agent', textOf(given.description) || given.prompt, {
        parts: [
          ...(textOf(given.prompt) === ''
            ? []
            : [{ kind: 'prose' as const, text: textOf(given.prompt) }]),
          ...(failed ? output : []),
        ],
      })
    case 'exit_plan_mode':
      return make('ExitPlanMode', given.plan, {
        parts: [
          ...(textOf(given.plan) === ''
            ? []
            : [{ kind: 'prose' as const, text: textOf(given.plan) }]),
          ...(failed ? output : []),
        ],
      })
    case 'ask_user_question':
      // Not before it says what it asks.
      return result === null ? [] : make('AskUserQuestion', questionsIn(given)[0]?.question)
    default:
      return make(toolName(tool), subjectOf(given), {
        parts: [...(Object.keys(given).length === 0 ? [] : [inputPart(given)]), ...output],
      })
  }
}

/** A plan among the questions the harness asks, which it wants the user to approve; `null` for none. */
function planIn(input: Fields): { id: unknown; approve: string; decline: string } | null {
  for (const { id, intent, options } of listOf(input.questions)) {
    const { kind, approve } = fieldsOf(intent)
    if (kind !== 'plan-review') continue
    const labels = listOf(options).map(({ label }) => textOf(label))
    return {
      id,
      approve: textOf(approve),
      decline: labels.find((label) => label !== approve) ?? '',
    }
  }
  return null
}

/** What the harness asks, as the chat view shows it. */
export function deepSeekAskCard({ id, tool, input }: ChatViewAsk): AskCard {
  const [first] = listOf(input.questions)
  if (planIn(input) !== null) return { kind: 'plan', plan: textOf(first?.detail), modes: [] }
  if (first !== undefined) {
    // What is picked for the session itself, as its model is, is no part of what is said.
    const passes = first.current !== undefined
    return { kind: 'questions', questions: questionsIn(input), ...(passes && { passes }) }
  }
  const given = fieldsOf(input.given)
  const reason = textOf(input.reason)
  const said: ToolPart[] = reason === '' ? [] : [{ kind: 'prose', text: reason }]
  // What it is to do beyond the sandbox, and why, is what is asked: the reason says as much.
  const { sandbox_permissions: _beyond, justification: _why, timeoutMs: _most, ...rest } = given
  const calls = callsOf({ id: String(id), name: tool, input: given }, null, false).flatMap(perFile)
  return {
    kind: 'approval',
    calls: calls.map((call, index) => ({
      ...call,
      parts: [
        ...(index === 0 ? said : []),
        ...call.parts,
        // All of a patch is in the parts of its files.
        ...(tool === 'apply_patch' ? [] : unsaidParts(call, rest)),
      ],
    })),
    always: null,
  }
}

/**
 * The user's answer as the harness takes it; `null` where they answer none of
 * what it asks, which ends its turn, so that they can say what they want
 * instead. One who allows no call has it go on without.
 */
export function deepSeekAnswer(
  { input }: Pick<ChatViewAsk, 'input'>,
  answer: ChatViewAnswer,
): unknown {
  const questions = listOf(input.questions)
  if (questions.length === 0) return answer.allow ? 'allowed-once' : 'rejected'
  if (!answer.allow) return null
  const plan = planIn(input)
  if (plan !== null) return { answers: [{ id: plan.id, selected: [plan.approve] }] }
  const shown = questionsIn(input)
  return {
    answers: questions.map(({ id }, index) => {
      const asked = shown[index]!
      const { labels, own } = pickedIn(asked, answer.answers?.[asked.question] ?? '')
      return { id, selected: labels, ...(own !== '' && { custom: own }) }
    }),
  }
}

/** What the harness takes for a plan the user wants changed, by their words on it; `null` for anything but a plan. */
export function deepSeekPlanFeedback(
  { input }: Pick<ChatViewAsk, 'input'>,
  words: string,
): unknown {
  const plan = planIn(input)
  return plan === null
    ? null
    : { answers: [{ id: plan.id, selected: [plan.decline], custom: words }] }
}
