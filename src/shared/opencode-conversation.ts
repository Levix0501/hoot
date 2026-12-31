/**
 * OpenCode's conversation as a chat view shows it: the rows Hoot makes of the
 * messages its server keeps, what those rows and what OpenCode asks are to
 * the reader, and what OpenCode takes for an answer.
 */
import type {
  AlwaysAllowed,
  AnsweredQuestions,
  AskCard,
  AskedQuestion,
  ChatViewAsk,
  ChatViewItem,
  ChatViewRow,
  ChatViewToolUse,
  FoundPage,
  ToolCall,
  ToolPart,
} from './chat-view'
import { isChatPicture, withPictures } from './chat-view-pictures'
import {
  callOfChanges,
  changeCall,
  changesIn,
  colored,
  commandParts,
  exitIn,
  type Fields,
  fieldsOf,
  type FileChange,
  firstLine,
  foundPage,
  inputPart,
  itemsOf,
  listOf,
  MAX_CHANGE,
  newLines,
  outputParts,
  pickedIn,
  pictured,
  plain,
  printed,
  searchParts,
  shortened,
  subjectOf,
  textOf,
  todoList,
  todoOf,
  unanswered,
  unsaidParts,
} from './conversation-parts'

/** The names some tools had in earlier versions, which a conversation can still have. */
const RENAMED: Readonly<Record<string, string | undefined>> = {
  bash: 'shell',
  task: 'subagent',
  apply_patch: 'patch',
}

function toolOf(name: unknown): string {
  return RENAMED[textOf(name)] ?? textOf(name)
}

/** The name of an agent as OpenCode shows it: `Build` for `build`. */
export function openCodeAgentName(agent: unknown): string {
  return textOf(agent).replace(/\b\w/g, (letter) => letter.toUpperCase())
}

/** The path of a file by its `file:` address; empty for any other. */
function filePath(uri: string): string {
  if (!uri.startsWith('file:')) return ''
  try {
    const path = decodeURIComponent(new URL(uri).pathname)
    return /^\/[a-z]:/i.test(path) ? path.slice(1).replaceAll('/', '\\') : path
  } catch {
    return ''
  }
}

/** What a message of the user's says, with the pictures it has; empty where there is nothing to see of it. */
export function openCodeMessageText({ text, files, skills }: Fields): string {
  const pictures: string[] = []
  const names: string[] = []
  for (const { source, name } of listOf(files)) {
    const path = filePath(textOf(fieldsOf(source).uri))
    if (isChatPicture(path)) pictures.push(path)
    else names.push(textOf(name))
  }
  names.push(...listOf(skills).map(({ name }) => textOf(name)))
  // Its text names what comes with it, where it has one.
  const words = textOf(text).trim() || names.filter(Boolean).join(' ')
  return withPictures(words, pictures)
}

/** The kinds of texts OpenCode's agent writes: for the user, and what it thinks before. */
export type OpenCodeText = 'text' | 'reasoning'

/** The row of a text OpenCode wrote, by its message and which of its kind it is there. */
export function openCodeTextRow(message: unknown, kind: OpenCodeText, ordinal: unknown): string {
  return `${textOf(message)}/${kind}:${String(ordinal)}`
}

/** The row of a call of a tool's, by its message and its id there. */
export function openCodeCallRow(message: unknown, call: unknown): string {
  return `${textOf(message)}/${textOf(call)}`
}

/** What a tool did to each file, or is to, as OpenCode tells it. */
function changesOf(files: unknown): FileChange[] {
  return listOf(files).map(({ file, patch, status, additions, deletions }) => {
    const type = status === 'added' ? 'add' : status === 'deleted' ? 'delete' : 'update'
    const lines = textOf(patch).split('\n')
    const first = lines.findIndex((line) => line.startsWith('@@'))
    const places = first === -1 ? [] : lines.slice(first)
    const sign = type === 'add' ? '+' : '-'
    const diff = (
      type === 'update'
        ? places
        : places.filter((line) => line.startsWith(sign)).map((line) => line.slice(1))
    ).join('\n')
    return {
      path: textOf(file),
      movedTo: '',
      type,
      added: Number(additions) || 0,
      removed: Number(deletions) || 0,
      diff: diff.length > MAX_CHANGE ? '' : diff,
    }
  })
}

/** What a tool was given, without texts longer than a chat view takes; nothing while that is still being written. */
function givenTo({ state }: Fields): Fields {
  return Object.fromEntries(
    Object.entries(fieldsOf(fieldsOf(state).input)).map(([name, value]) => [
      name,
      typeof value === 'string' && value.length > MAX_CHANGE ? '' : value,
    ]),
  )
}

/** The pictures among what a tool gave back. */
export function openCodePictures(content: unknown): Fields[] {
  return listOf(content).filter(
    ({ type, mime }) => type === 'file' && textOf(mime).startsWith('image/'),
  )
}

/** What a search says that found nothing. */
const NOTHING_FOUND = 'No search results found.'

/**
 * The pages a search found, as OpenCode lists them: each by a heading that
 * leads to it, with when it was written, where that is known, and some of
 * what it says; `null` for any other text.
 */
function pagesIn(text: string): FoundPage[] | null {
  const pages = text.split(/\n\n(?=## \[.*\]\(\S+\)(?:\n|$))/).flatMap((part) => {
    const [, title, address, says] =
      /^## \[(.*)\]\((\S+)\)(?:\nPublished: .*)?([\s\S]*)$/.exec(part) ?? []
    return address === undefined ? [] : [foundPage(title, address, says)]
  })
  return pages.length > 0 || text.startsWith(NOTHING_FOUND) ? pages : null
}

/** Whether the user stopped the agent while it wrote what a tool is to do. */
function isUnwritten({ state, time }: Fields): boolean {
  const { input, error } = fieldsOf(state)
  const isGiven = Object.keys(fieldsOf(input)).length > 0
  return !isGiven && fieldsOf(error).type === 'aborted' && fieldsOf(time).ran === undefined
}

/** What a chat view is told of a call of a tool's. */
function callOf(part: Fields): Fields {
  if (isUnwritten(part)) return { status: 'unwritten' }
  const { status, content, error, metadata } = fieldsOf(part.state)
  const { exit, signal, timeout, files, answers, sessionID, status: went } = fieldsOf(metadata)
  const output = [printed(content), textOf(fieldsOf(error).message)].filter(Boolean).join('\n')
  const pages = part.name === 'websearch' && status === 'completed' ? pagesIn(output) : null
  if (pages !== null) return { status, given: givenTo(part), pages }
  return {
    status,
    given: givenTo(part),
    output: shortened(colored(output).trimEnd()),
    ...pictured(openCodePictures(content).length),
    ...(exit !== undefined && { exit }),
    // A command that was, which may have no code then.
    ...((signal !== undefined || timeout === true) && { stopped: true }),
    ...(files !== undefined && { changes: changesOf(files) }),
    ...(answers !== undefined && { answers }),
    // The conversation of a subagent's, which can go on after the call.
    ...(sessionID !== undefined && { child: sessionID, goesOn: went === 'running' }),
  }
}

/** When something began, and when it was done, as far as OpenCode tells. */
function timesOf(time: unknown): { began?: number; ended?: number } {
  const { created, completed } = fieldsOf(time)
  return {
    ...(typeof created === 'number' && { began: created }),
    ...(typeof completed === 'number' && { ended: completed }),
  }
}

/** The rows of what the agent did in a step: what it thought and wrote, the tools it called, and what went wrong. */
function stepRows(id: string, { content, error, retry }: Fields): ChatViewRow[] {
  const written = { text: 0, reasoning: 0 }
  const textRow = (kind: OpenCodeText) => openCodeTextRow(id, kind, (written[kind] += 1) - 1)
  const rows = listOf(content).flatMap((part): ChatViewRow[] => {
    switch (part.type) {
      case 'text':
        return [{ id: textRow('text'), role: 'assistant', text: textOf(part.text) }]
      case 'reasoning': {
        const text = textOf(part.text)
        return [{ id: textRow('reasoning'), role: 'thought', text, ...timesOf(part.time) }]
      }
      case 'tool': {
        const use: ChatViewToolUse = {
          id: openCodeCallRow(id, part.id),
          name: toolOf(part.name),
          input: callOf(part),
          // How long a question takes is how long the user does.
          ...(part.name !== 'question' && timesOf(part.time)),
        }
        return [{ id: use.id, role: 'assistant', text: '', uses: [use] }]
      }
      default:
        return []
    }
  })
  // What it tries again after, or gave up on; not that the user stopped it, which its turn tells.
  const again = fieldsOf(fieldsOf(retry).error)
  const failure = textOf(again.message) === '' ? fieldsOf(error) : again
  if (textOf(failure.message) !== '' && failure.type !== 'aborted') {
    rows.push({ id: `${id}/error`, role: 'notice', level: 'error', text: textOf(failure.message) })
  }
  return rows
}

/** What OpenCode's terminal says of a message that is neither the user's nor the agent's; empty for one it says nothing of. */
function noticeOf(message: Fields): string {
  switch (message.type) {
    case 'agent-switched': {
      // Not the one a conversation starts with.
      const { agent, previous } = message
      if (textOf(previous) === '' || previous === agent) return ''
      return `Switched agent from ${openCodeAgentName(previous)} to ${openCodeAgentName(agent)}`
    }
    case 'model-switched': {
      const [model, previous] = [fieldsOf(message.model), fieldsOf(message.previous)]
      if (previous.id === undefined) return ''
      const variant = textOf(model.variant) || 'default'
      if (previous.id === model.id && previous.providerID === model.providerID) {
        return variant === (textOf(previous.variant) || 'default')
          ? ''
          : `Switched variant to ${variant}`
      }
      const named = variant === 'default' ? '' : ` (${variant})`
      return `Switched model to ${textOf(model.id)}${named}`
    }
    case 'location-switched':
      return `Moved to ${textOf(fieldsOf(message.location).directory)}`
    case 'skill':
      return `Skill ${textOf(message.name)}`
    case 'synthetic': {
      const about = textOf(message.description).replace(/\s+/g, ' ').trim()
      const { source, state, agent } = fieldsOf(message.metadata)
      const who =
        source === 'subagent'
          ? openCodeAgentName(agent) || 'Subagent'
          : source === 'shell'
            ? 'Shell'
            : source === 'codemode'
              ? 'Script'
              : null
      if (about === '' || who === null) return about
      const went = state === 'error' ? 'failed' : state === 'cancelled' ? 'cancelled' : 'finished'
      return `${who} ${went} · ${about}`
    }
    default:
      return ''
  }
}

/** The rows of a message by itself; none for one that shows nothing, such as what OpenCode adds for the model. */
function ownRows(message: Fields): ChatViewRow[] {
  const id = textOf(message.id)
  const row = (role: ChatViewRow['role'], text: string): ChatViewRow[] =>
    text === '' ? [] : [{ id, role, text }]
  switch (message.type) {
    // OpenCode can go back to before any of them.
    case 'user': {
      const { created } = fieldsOf(message.time)
      const sent = typeof created === 'number' ? { at: created } : {}
      return row('user', openCodeMessageText(message)).map((each) => ({
        ...each,
        ...sent,
        rewinds: true,
      }))
    }
    case 'assistant':
      return stepRows(id, message)
    // A command the user ran themselves.
    case 'shell': {
      const output = shortened(plain(textOf(fieldsOf(message.output).output)).trimEnd())
      return [
        ...row('user', `! ${textOf(message.command)}`),
        ...(output === '' ? [] : [{ id: `${id}/output`, role: 'output' as const, text: output }]),
      ]
    }
    case 'compaction': {
      const { type, message: failure } = fieldsOf(message.error)
      if (message.status === 'completed') {
        return [{ id, role: 'compacted', text: textOf(message.summary) }]
      }
      const failed = row('notice', type === 'aborted' ? '' : textOf(failure))
      return failed.map((each) => ({ ...each, level: 'error' }))
    }
    default:
      return row('notice', noticeOf(message))
  }
}

/** The rows of each message, which stay the same as long as it does. */
const madeRows = new WeakMap<Fields, ChatViewRow[]>()

function rowsOf(message: Fields): ChatViewRow[] {
  const rows = madeRows.get(message) ?? ownRows(message)
  madeRows.set(message, rows)
  return rows
}

/** What a subagent answered, out of what the agent is told of it. */
function backgroundResult(text: string): string {
  return text.replace(/^<background-result .*>\n/, '').replace(/\n<\/background-result>\s*$/, '')
}

/**
 * The rows of a conversation's messages, the first first. A text that
 * `isBeingWritten`, by its row (see `openCodeTextRow`), is not among them,
 * nor is what comes after it, which waits until it is there.
 */
export function openCodeRows(
  messages: readonly Fields[],
  isBeingWritten: (row: string) => boolean = () => false,
): ChatViewRow[] {
  const rows: ChatViewRow[] = []
  /** The last call of each subagent, by its conversation. */
  const subagents = new Map<unknown, ChatViewToolUse>()
  /** What went wrong last, which the end of a turn tells once more. */
  let failure = ''
  for (const message of messages) {
    for (const row of rowsOf(message)) {
      if (isBeingWritten(row.id)) return rows
      for (const use of row.uses ?? []) {
        const { child } = fieldsOf(use.input)
        if (child !== undefined) subagents.set(child, use)
      }
      const isText = row.role === 'thought' || (row.role === 'assistant' && row.uses === undefined)
      if (!isText || row.text.trim() !== '') rows.push(row)
    }
    const id = textOf(message.id)
    const wrong = textOf(fieldsOf(message.error).message)
    if (message.type === 'assistant' || message.type === 'compaction') failure = wrong
    if (message.type === 'idle') {
      if (message.outcome === 'interrupted') rows.push({ id, role: 'stopped', text: '' })
      else if (wrong !== '' && wrong !== failure) {
        rows.push({ id, role: 'notice', level: 'error', text: wrong })
      }
    }
    const { childID, state } = fieldsOf(message.metadata)
    const call = message.type === 'synthetic' ? subagents.get(childID) : undefined
    if (call !== undefined) {
      // The call again, with what came of it, which shows where it is.
      const answered = { state, result: shortened(backgroundResult(textOf(message.text))) }
      const use = { ...call, input: { ...fieldsOf(call.input), ...answered } }
      rows.push({ id: `${id}/result`, role: 'assistant', text: '', uses: [use] })
    }
  }
  return rows
}

/**
 * The conversation of `rows`: what the user and OpenCode wrote, and in
 * between the tool calls OpenCode made one after the other. While `busy`, a
 * call that is not done runs.
 */
export function openCodeItems(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[] {
  return itemsOf(rows, {
    message: (id, text) => ({ kind: 'message', id, text }),
    calls: ({ id, name, input }) => {
      const call = fieldsOf(input)
      return call.status === 'unwritten' ? [] : callsOf(id, name, call, busy)
    },
    questions: ({ name, input }) => (name === 'question' ? questionsOf(fieldsOf(input)) : null),
  })
}

/** How what came of questions reads that the user put away, or stopped OpenCode at. */
const PUT_AWAY = /\bdismissed\b|\babort|\binterrupt|\bcancel/i

/** The questions a call asks; `null` before it says what it asks, and for one that went wrong, which is a call as all are. */
function questionsOf(call: Fields): AnsweredQuestions | null {
  const questions = listOf(fieldsOf(call.given).questions).map(
    ({ question, header, options, multiple }): AskedQuestion => ({
      question: textOf(question),
      header: textOf(header),
      options: listOf(options).map(({ label, description }) => ({
        label: textOf(label),
        description: textOf(description),
        preview: null,
      })),
      several: multiple === true,
    }),
  )
  if (questions.length === 0) return null
  if (call.status === 'error') {
    return PUT_AWAY.test(textOf(call.output)) ? unanswered(questions) : null
  }
  if (!Array.isArray(call.answers)) return { questions, answers: null }
  const answers: unknown[] = call.answers
  return {
    questions,
    answers: questions.map((_question, index) => {
      const answer = answers[index]
      return Array.isArray(answer) ? answer.map(textOf).join(', ') : ''
    }),
  }
}

/** How a call is doing. */
function statusOf(tool: string, call: Fields, busy: boolean): ToolCall['status'] {
  const { status, exit, stopped, state, goesOn } = call
  if (status === 'error' || state === 'error') return 'failed'
  if (tool === 'shell' && (stopped || (typeof exit === 'number' && exit !== 0))) return 'failed'
  const runs = status === 'completed' ? goesOn === true && state === undefined : true
  return runs && busy ? 'running' : 'done'
}

/** Code to see of a call, if any, in the language of the file `name`. */
function code(text: unknown, name: string): ToolPart[] {
  return textOf(text) === '' ? [] : [{ kind: 'code', text: textOf(text), name }]
}

/** Markdown to see of a call, if any. */
function prose(text: unknown): ToolPart[] {
  return textOf(text) === '' ? [] : [{ kind: 'prose', text: textOf(text) }]
}

/** What OpenCode says of a file or a folder before what is in it, and after that where it goes on. */
const READ_NOTES =
  /^Read (?:file|directory) .*, (?:0 |lines? |entries )\S.*(?:\n|$)|\n\[Output truncated\. Continue reading with offset: \d+\]$/g

/** What it says after what a command printed of how that ended, where that was not well. */
const EXIT_NOTE = /\n*(?:Exit code:|Exited with code) (\d+)(?: \(SIG\w+\))?\s*$/

/** What it says in place of what a command printed that printed nothing. */
const NO_OUTPUT = /^\(no output(?:, exit code 0)?\)\s*$/

/** What a call shows as, if as anything. */
function callsOf(id: string, tool: string, call: Fields, busy: boolean): ToolCall[] {
  const given = fieldsOf(call.given)
  const told = textOf(call.output)
  // A command may well say as much of itself, which is its own output.
  const isNoted = call.status === 'completed' && call.exit !== 0
  const ended = isNoted ? exitIn(told, EXIT_NOTE) : { output: told, exit: null }
  const exit = typeof call.exit === 'number' ? call.exit : ended.exit
  const status = statusOf(tool, { ...call, exit }, busy)
  const output = outputParts(call.output, status === 'failed')
  const make = (name: string, subject: unknown, more: Partial<ToolCall> = {}): ToolCall[] => [
    {
      id,
      name,
      subject: firstLine(textOf(subject)),
      file: null,
      lines: null,
      status,
      ...(status === 'running' && call.status === 'streaming' && { writing: true }),
      parts: output,
      ...pictured(call.pictures),
      ...more,
    },
  ]
  switch (tool) {
    case 'shell':
      return make('Shell', given.command, {
        parts: commandParts(
          given,
          'sh',
          ended.output.replace(NO_OUTPUT, ''),
          status === 'failed',
          exit,
        ),
      })
    case 'execute':
      return make('Script', given.code, { parts: [...code(given.code, 'script.ts'), ...output] })
    case 'read':
      return make('Read', given.path, {
        file: textOf(given.path) || null,
        // Of a picture it says no more than that it is one.
        parts:
          call.pictures === undefined
            ? outputParts(textOf(call.output).replace(READ_NOTES, ''), status === 'failed')
            : [],
      })
    case 'glob':
      return make('Glob', given.pattern)
    case 'grep':
      return make('Grep', given.pattern)
    case 'webfetch':
      return make('WebFetch', given.url)
    case 'websearch':
      return make('Web search', given.query, {
        ...(Array.isArray(call.pages) && { parts: searchParts(call.pages as FoundPage[], '') }),
      })
    case 'skill':
      return make('Skill', given.id)
    case 'edit':
    case 'write':
    case 'patch': {
      const failed = status === 'failed' ? output : []
      const changes = changesIn(call.changes).map((change) => changeCall(id, change, status))
      if (changes.length > 0) return callOfChanges(id, changes, failed)
      if (tool === 'patch') {
        const [, first] =
          /^\*\*\* (?:Add|Update|Delete) File: (.+)$/m.exec(textOf(given.patchText)) ?? []
        return make('Edit', first, {
          file: first ?? null,
          parts: [...code(given.patchText, 'changes.patch'), ...failed],
        })
      }
      const path = textOf(given.path)
      const file = path || null
      if (tool === 'write') {
        const parts = [...code(given.content, path), ...failed]
        // An older one tells no more of a file that was there before.
        if (told.startsWith('Wrote file ')) return make('Edit', path, { file, parts })
        const lines = call.status === 'completed' ? newLines(textOf(given.content)) : null
        return make('Write', path, { file, lines, parts })
      }
      const [before, after] = [textOf(given.oldString), textOf(given.newString)]
      const edit: ToolPart[] = before === after ? [] : [{ kind: 'edit', name: path, before, after }]
      return make('Edit', path, { file, parts: [...edit, ...failed] })
    }
    case 'todowrite': {
      const todos = listOf(given.todos).map((todo) => todoOf(todo.content, todo.status))
      return make('TodoWrite', '', status === 'failed' ? {} : todoList(todos))
    }
    case 'question': {
      const [first] = listOf(given.questions)
      // Not before it says what it asks.
      return first === undefined ? [] : make('AskUserQuestion', first.question)
    }
    case 'subagent': {
      // What the call itself gives back of one that goes on is meant for the agent.
      const result = call.goesOn === true ? call.result : call.output
      return make('Agent', textOf(given.description) || given.prompt, {
        parts: [
          ...prose(given.prompt),
          ...(status === 'failed' && !result ? output : prose(result)),
        ],
      })
    }
    default:
      return make(tool, subjectOf(given), {
        parts: [...(Object.keys(given).length === 0 ? [] : [inputPart(given)]), ...output],
      })
  }
}

/** What OpenCode asks, before it has a number. */
type Asked = Omit<ChatViewAsk, 'id' | 'agent'>

/** What of OpenCode's questions `openCodeAnswers` needs besides what the window shows. */
interface Question {
  /** What its answer goes by. */
  key: string
  header: string
  question: string
  options: { label: string; description: string; value: string }[]
  several: boolean
}

function questionsIn(input: Fields): Question[] {
  return Array.isArray(input.questions) ? (input.questions as Question[]) : []
}

/**
 * What a request for a permission asks, for a chat view to answer: `part` is
 * the call that needs it, as the conversation has it, where it could be found.
 */
export function openCodePermission(request: Fields, part: Fields | null): Asked {
  const { files, diff: _diff, ...about } = fieldsOf(request.metadata)
  return {
    tool: toolOf(request.action),
    input: {
      call: part === null ? null : { tool: toolOf(part.name), given: givenTo(part) },
      changes: changesOf(files),
      resources: Array.isArray(request.resources) ? request.resources.map(textOf) : [],
      about,
      message: textOf(request.message),
    },
    suggestions: Array.isArray(request.save) ? request.save : [],
  }
}

/** The questions a form asks, for a chat view to answer; `null` for a form that is no such, which is left to the terminal. */
export function openCodeQuestions({ metadata, fields }: Fields): Asked | null {
  if (fieldsOf(metadata).kind !== 'question') return null
  const questions = listOf(fields).map((field): Question => ({
    key: textOf(field.key),
    header: textOf(field.title),
    question: textOf(field.description) || textOf(field.title),
    options: listOf(field.options).map(({ label, description, value }) => ({
      label: textOf(label),
      description: textOf(description),
      value: textOf(value) || textOf(label),
    })),
    several: field.type === 'multiselect',
  }))
  return questions.length === 0
    ? null
    : { tool: 'questions', input: { questions }, suggestions: [] }
}

/** The tools that are told by what they are given: what OpenCode says of a call besides is no more than that. */
const TOLD_BY_INPUT = new Set([
  'shell',
  'read',
  'glob',
  'grep',
  'webfetch',
  'websearch',
  'skill',
  'subagent',
])

/** The calls a permission is asked for, with all they are to do. */
function askedCalls(id: string, tool: string, input: Fields): ToolCall[] {
  const made = fieldsOf(input.call)
  const given = fieldsOf(made.given)
  const resources = Array.isArray(input.resources) ? input.resources.map(textOf) : []
  const calls = (callId: string, name: string, of: Fields) =>
    callsOf(callId, name, { status: 'completed', given: of }, false).map((call) => ({
      ...call,
      subject: call.subject || resources.join(', '),
      lines: null,
      parts: [...call.parts, ...unsaidParts(call, of)],
    }))
  if (tool === 'edit') {
    const changes = changesIn(input.changes)
    if (changes.length === 0) return calls(id, textOf(made.tool) || tool, given)
    return changes.map((change, index) => changeCall(`${id}/${index}`, change, 'done'))
  }
  // A folder outside the project, and the call that needs it.
  if (tool === 'external_directory') {
    const folder: ToolCall = {
      id,
      name: 'External directory',
      subject: resources.join(', '),
      file: null,
      lines: null,
      status: 'done',
      parts: [],
    }
    return input.call === null
      ? [folder]
      : [folder, ...calls(`${id}/call`, textOf(made.tool), given)]
  }
  // One that a script makes is told by what it needs.
  const own = made.tool === tool ? given : {}
  const known = TOLD_BY_INPUT.has(tool) && Object.keys(own).length > 0
  if (known) return calls(id, tool, own)
  if (tool === 'shell') return calls(id, tool, { command: resources.join('\n') })
  return calls(id, tool, { ...fieldsOf(input.about), ...own })
}

/** What OpenCode asks, as the chat view shows it. */
export function openCodeAskCard({ id, tool, input, suggestions }: ChatViewAsk): AskCard {
  if (tool === 'questions') {
    return {
      kind: 'questions',
      questions: questionsIn(input).map(({ question, header, options, several }) => ({
        question,
        header,
        options: options.map(({ label, description }) => ({ label, description, preview: null })),
        several,
      })),
    }
  }
  const [first, ...others] = askedCalls(String(id), tool, input)
  const message = textOf(input.message)
  const said: ToolPart[] = message === '' ? [] : [{ kind: 'prose', text: message }]
  const calls =
    first === undefined ? [] : [{ ...first, parts: [...said, ...first.parts] }, ...others]
  // Everything of the kind goes by its name.
  const kind = tool === 'edit' ? 'Edit' : (first?.name ?? tool)
  const these = suggestions.map(textOf).map((each) => (each === '*' ? kind : each))
  const always: AlwaysAllowed = { kind: 'these', these, session: false }
  return { kind: 'approval', calls, always: these.length === 0 ? null : always }
}

/** The answers to the questions of a form (see `openCodeQuestions`), as OpenCode takes them. */
export function openCodeAnswers(
  { input }: Pick<ChatViewAsk, 'input'>,
  answers: Readonly<Record<string, string>>,
): Record<string, string | string[]> {
  return Object.fromEntries(
    questionsIn(input).flatMap(({ key, question, options, several }) => {
      const asked = { options: options.map((each) => ({ ...each, preview: null })), several }
      const { labels, own } = pickedIn(asked, answers[question] ?? '')
      const picked = labels.map((label) => options.find((each) => each.label === label)!.value)
      const given = own === '' ? picked : [...picked, own]
      // What the user left out has no answer of its own.
      if (given.length === 0) return []
      return [[key, several ? given : given[0]!]]
    }),
  )
}
