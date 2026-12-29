/**
 * OpenCode's conversation as a chat view shows it: the rows Hoot makes of the
 * messages its server keeps, what those rows and what OpenCode asks are to
 * the reader, and what OpenCode takes for an answer.
 */
import type {
  AlwaysAllowed,
  AskCard,
  ChatViewAsk,
  ChatViewItem,
  ChatViewRow,
  ChatViewToolUse,
  ToolCall,
  ToolPart,
} from './chat-view'
import { isChatPicture, withPictures } from './chat-view-pictures'
import {
  changeCall,
  changesIn,
  fieldsOf,
  firstLine,
  inputPart,
  itemsOf,
  lineCount,
  listOf,
  MAX_CHANGE,
  outputParts,
  pictured,
  plain,
  printed,
  shortened,
  subjectOf,
  textOf,
  unsaidParts,
  type Fields,
  type FileChange,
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

/** The row of a text OpenCode wrote, by its message and which of the texts there it is. */
export function openCodeTextRow(message: unknown, ordinal: unknown): string {
  return `${textOf(message)}/text:${String(ordinal)}`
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

/** What a chat view is told of a call of a tool's. */
function callOf(part: Fields): Fields {
  const { status, content, error, metadata } = fieldsOf(part.state)
  const { exit, files, answers, sessionID, status: went } = fieldsOf(metadata)
  const output = [printed(content), textOf(fieldsOf(error).message)].filter(Boolean).join('\n')
  return {
    status,
    given: givenTo(part),
    output: shortened(plain(output).trimEnd()),
    ...pictured(openCodePictures(content).length),
    ...(exit !== undefined && { exit }),
    ...(files !== undefined && { changes: changesOf(files) }),
    ...(answers !== undefined && { answers }),
    // The conversation of a subagent's, which can go on after the call.
    ...(sessionID !== undefined && { child: sessionID, goesOn: went === 'running' }),
  }
}

/** The rows of what the agent did in a step: what it wrote, the tools it called, and what went wrong. */
function stepRows(id: string, { content, error, retry }: Fields): ChatViewRow[] {
  let texts = 0
  const rows = listOf(content).flatMap((part): ChatViewRow[] => {
    if (part.type === 'text') {
      texts += 1
      return [{ id: openCodeTextRow(id, texts - 1), role: 'assistant', text: textOf(part.text) }]
    }
    if (part.type !== 'tool') return []
    const use = { id: `${id}/${textOf(part.id)}`, name: toolOf(part.name), input: callOf(part) }
    return [{ id: use.id, role: 'assistant', text: '', uses: [use] }]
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
    case 'user':
      return row('user', openCodeMessageText(message))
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
      if (row.role !== 'assistant' || row.uses !== undefined || row.text.trim() !== '') {
        rows.push(row)
      }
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
    calls: ({ id, name, input }) => callsOf(id, name, fieldsOf(input), busy),
  })
}

/** How a call is doing. */
function statusOf(tool: string, call: Fields, busy: boolean): ToolCall['status'] {
  const { status, exit, state, goesOn } = call
  if (status === 'error' || state === 'error') return 'failed'
  if (tool === 'shell' && exit !== undefined && exit !== 0) return 'failed'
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

/** What a call shows as: itself, or for a change of several files, one for each. */
function callsOf(id: string, tool: string, call: Fields, busy: boolean): ToolCall[] {
  const given = fieldsOf(call.given)
  const status = statusOf(tool, call, busy)
  const output = outputParts(call.output, status === 'failed')
  const make = (name: string, subject: unknown, more: Partial<ToolCall> = {}): ToolCall[] => [
    {
      id,
      name,
      subject: firstLine(textOf(subject)),
      file: null,
      lines: null,
      status,
      parts: output,
      ...pictured(call.pictures),
      ...more,
    },
  ]
  switch (tool) {
    case 'shell':
      return make('Shell', given.command, {
        parts: [...code(given.command, 'command.sh'), ...output],
      })
    case 'execute':
      return make('Script', given.code, { parts: [...code(given.code, 'script.ts'), ...output] })
    case 'read':
      return make('Read', given.path, {
        file: textOf(given.path) || null,
        // Of a picture it says no more than that it is one.
        ...(call.pictures !== undefined && { parts: [] }),
      })
    case 'glob':
      return make('Glob', given.pattern)
    case 'grep':
      return make('Grep', given.pattern)
    case 'webfetch':
      return make('WebFetch', given.url)
    case 'websearch':
      return make('Web search', given.query)
    case 'skill':
      return make('Skill', given.id)
    case 'edit':
    case 'write':
    case 'patch': {
      const changes = changesIn(call.changes)
      if (changes.length > 0) {
        return changes.map((change, index) =>
          changeCall(index === 0 ? id : `${id}/${index}`, change, status),
        )
      }
      const failed = status === 'failed' ? output : []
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
        const added = lineCount(textOf(given.content))
        return make('Write', path, {
          file,
          lines: call.status === 'completed' && added > 0 ? { added, removed: 0 } : null,
          parts: [...code(given.content, path), ...failed],
        })
      }
      const [before, after] = [textOf(given.oldString), textOf(given.newString)]
      const edit: ToolPart[] = before === after ? [] : [{ kind: 'edit', name: path, before, after }]
      return make('Edit', path, { file, parts: [...edit, ...failed] })
    }
    case 'todowrite': {
      const todos = listOf(given.todos)
      const list = todos.map(
        (todo) => `- [${todo.status === 'completed' ? 'x' : ' '}] ${textOf(todo.content)}`,
      )
      const now = todos.find((todo) => todo.status === 'in_progress')
      return make('TodoWrite', now?.content, {
        parts: list.length === 0 ? output : [{ kind: 'prose', text: list.join('\n') }],
      })
    }
    case 'question': {
      const questions = listOf(given.questions)
      // Not before it says what it asks.
      if (questions.length === 0) return []
      const answers: unknown[] = Array.isArray(call.answers) ? call.answers : []
      const answered: ToolPart = {
        kind: 'answers',
        answers: questions.map(({ question }, index) => {
          const answer = answers[index]
          return {
            question: textOf(question),
            answer: Array.isArray(answer) ? answer.map(textOf).join(', ') : '',
          }
        }),
      }
      return make('AskUserQuestion', questions[0]!.question, {
        parts: [answered, ...(status === 'failed' ? output : [])],
      })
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
    questionsIn(input).map(({ key, question, options, several }) => {
      const answer = answers[question] ?? ''
      if (!several) return [key, options.find(({ label }) => label === answer)?.value ?? answer]
      // What the user picked, in the order it is offered, and after it what they wrote themselves.
      const picked: string[] = []
      let rest = answer
      for (const { label, value } of options) {
        if (rest !== label && !rest.startsWith(`${label}, `)) continue
        picked.push(value)
        rest = rest.slice(label.length + 2)
      }
      return [key, rest === '' ? picked : [...picked, rest]]
    }),
  )
}
