/**
 * Grok Build's conversation as a chat view shows it: what the rows Hoot's
 * ACP session program (see src/acp/grok.ts) makes of Grok Build's updates
 * are to the reader, what it asks to be allowed, chosen or answered, and how
 * the user's answer maps back to the protocol.
 */
import type {
  AlwaysAllowed,
  AskCard,
  AnsweredQuestions,
  AskedQuestion,
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewItem,
  ChatViewRow,
  ChatViewToolResult,
  ChatViewToolUse,
  PlanMode,
  Todo,
  ToolCall,
} from './chat-view'
import {
  changedLines,
  commandParts,
  exitIn,
  type Fields,
  fieldsOf,
  type FileEdits,
  firstLine,
  inputPart,
  itemsOf,
  listOf,
  MAX_CHANGE,
  newLines,
  outputParts,
  perFile,
  pickedIn,
  pictured,
  type PlanCall,
  type ShellLanguage,
  subjectOf,
  textOf,
  todoList,
  todoOf,
  toolName,
  unanswered,
  unsaidParts,
} from './conversation-parts'

/** What the plan card of Grok Build offers to go on with once approved. */
export const GROK_PLAN_MODES: readonly PlanMode[] = ['default', 'auto', 'bypassPermissions']

/** A diff block emitted in an ACP `tool_call` / `tool_call_update` content list. */
export interface GrokDiff {
  path: string
  oldText?: string | null
  newText: string
}

/** The changes to each file, as the diff blocks of a call's result tell them. */
export function grokEditsOf(diffs: readonly GrokDiff[]): FileEdits[] {
  const files = new Map<string, FileEdits>()
  for (const diff of diffs) {
    const name = diff.path.trim()
    if (name === '') continue
    const before = textOf(diff.oldText)
    const after = textOf(diff.newText)
    const file = files.get(name) ?? { path: name, added: 0, removed: 0, places: [] }
    files.set(name, file)
    const { added, removed } = changedLines(before, after)
    file.added += added
    file.removed += removed
    if (before.length + after.length <= MAX_CHANGE) file.places.push({ before, after })
  }
  return [...files.values()]
}

/** Questions of a local choice (`/model`, `/effort`, `/mode`) or of `x.ai/ask_user_question`. */
function questionsIn(input: Fields): AskedQuestion[] {
  return listOf(input.questions).map(
    ({ question, detail, header, options, multiSelect, current, takesWords }) => ({
      question: [textOf(question), textOf(detail)].filter(Boolean).join('\n\n'),
      header: textOf(header),
      options: listOf(options).map(({ label, description, preview }) => ({
        label: textOf(label),
        description: textOf(description),
        preview: textOf(preview) === '' ? null : textOf(preview),
      })),
      several: multiSelect === true,
      ...(typeof current === 'string' && { current }),
      ...(takesWords === false && { takesWords: false }),
    }),
  )
}

/** What the user answered to Grok Build's questions, as the protocol takes it. */
export type GrokAskUserResponse =
  | {
      outcome: 'accepted'
      /** The picked labels (with `Other` by any words of the user's), by each question's text. Unanswered questions are left out. */
      answers: Record<string, string[]>
      /** What the user wrote or picked as a preview, for the questions that had either. */
      annotations?: Record<string, { preview?: string; notes?: string }>
    }
  | { outcome: 'cancelled' }

/** What the user answered to Grok Build's plan, as the protocol takes it. */
export type GrokExitPlanResponse =
  | { outcome: 'approved' }
  | { outcome: 'cancelled'; feedback: string }
  | { outcome: 'abandoned' }

/** What the user answered to a tool call's permission request. */
export type GrokPermissionResponse = 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always'

/** The answers to questions, as `grokAnswer` gives them, or the user's words on a plan. */
function askUserResponse(input: Fields, answer: ChatViewAnswer): GrokAskUserResponse {
  if (!answer.allow) return { outcome: 'cancelled' }
  const raw = listOf(input.questions)
  const shown = questionsIn(input)
  const answers: Record<string, string[]> = {}
  const annotations: Record<string, { preview?: string; notes?: string }> = {}
  raw.forEach((question, index) => {
    const key = textOf(question.question)
    const asked = shown[index]
    if (key === '' || asked === undefined) return
    const { labels, own } = pickedIn(asked, answer.answers?.[asked.question] ?? '')
    const picked = [...labels]
    const notes = own.trim()
    if (notes !== '') picked.push('Other')
    if (picked.length > 0) answers[key] = picked
    let preview: string | undefined
    if (!asked.several && labels.length === 1) {
      const option = listOf(question.options).find(({ label }) => textOf(label) === labels[0])
      const given = textOf(option?.preview)
      if (given !== '') preview = given
    }
    if (preview !== undefined || notes !== '') {
      annotations[key] = {
        ...(preview !== undefined && { preview }),
        ...(notes !== '' && { notes }),
      }
    }
  })
  return {
    outcome: 'accepted',
    answers,
    ...(Object.keys(annotations).length > 0 && { annotations }),
  }
}

/** Whether an ask of this tool is one of the questions it asks, or a local choice. */
function asksQuestions({ tool }: Pick<ChatViewAsk, 'tool'>): boolean {
  return tool === 'choice' || tool === 'ask_user_question'
}

/**
 * Maps the user's answer in the chat view to what Grok Build takes: the
 * answers to its questions (or a local choice), the plan's decision, or the
 * permission of a tool call.
 */
export function grokAnswer(
  ask: Pick<ChatViewAsk, 'tool' | 'input' | 'suggestions'>,
  answer: ChatViewAnswer,
): GrokAskUserResponse | GrokExitPlanResponse | GrokPermissionResponse {
  if (asksQuestions(ask)) return askUserResponse(ask.input, answer)
  if (ask.tool === 'exit_plan_mode') {
    return answer.allow ? { outcome: 'approved' } : { outcome: 'abandoned' }
  }
  if (!answer.allow) return 'reject_once'
  return answer.always === true ? 'allow_always' : 'allow_once'
}

/** What Grok Build takes for a plan the user wants changed, by their words on it. */
export function grokPlanFeedback(
  _ask: Pick<ChatViewAsk, 'tool'>,
  words: string,
): GrokExitPlanResponse {
  return { outcome: 'cancelled', feedback: words }
}

/** A plan the session asks to approve, as the chat view shows it. */
function planCard({ input }: Pick<ChatViewAsk, 'input'>): AskCard {
  const plan = textOf(input.plan)
  return {
    kind: 'plan',
    plan: plan === '' ? null : plan,
    modes: GROK_PLAN_MODES,
    takesWords: false,
    stops: true,
  }
}

/** What a call shows as: its canonical name, by the name Grok Build gives it and its protocol kind. */
export function grokToolName(name: string, kind: string): string {
  const squeezed = name.toLowerCase().replace(/[\s_-]+/g, '')
  switch (squeezed) {
    case 'bash':
      return 'Bash'
    case 'shell':
    case 'runcommand':
    case 'runterminalcmd':
    case 'runterminalcommand':
    case 'executecommand':
    case 'terminal':
    case 'command':
    case 'exec':
      return 'Shell'
    case 'read':
    case 'readfile':
    case 'viewfile':
      return 'Read'
    case 'edit':
    case 'editfile':
    case 'replaceinfile':
    case 'searchreplace':
      return 'Edit'
    case 'write':
    case 'writefile':
    case 'createfile':
      return 'Write'
    case 'delete':
    case 'deletefile':
    case 'removefile':
      return 'Delete'
    case 'listdir':
    case 'listdirectory':
    case 'ls':
      return 'ListDir'
    case 'grep':
      return 'Grep'
    case 'search':
    case 'searchfiles':
    case 'findinfile':
      return 'Search'
    case 'glob':
    case 'findfiles':
      return 'Glob'
    case 'websearch':
      return 'WebSearch'
    case 'webfetch':
    case 'fetchurl':
    case 'readurl':
      return 'WebFetch'
    case 'task':
    case 'subagent':
    case 'agent':
    case 'spawnagent':
    case 'spawnsubagent':
      return 'Task'
    case 'todowrite':
    case 'todo':
    case 'updateplan':
      return 'TodoWrite'
    case 'askuserquestion':
    case 'askquestion':
      return 'AskUserQuestion'
    case 'exitplanmode':
      return 'ExitPlanMode'
    default:
      break
  }
  switch (kind) {
    case 'execute':
      return 'Bash'
    case 'read':
      return 'Read'
    case 'edit':
      return 'Edit'
    case 'delete':
      return 'Delete'
    case 'search':
      return 'Search'
    case 'fetch':
      return 'WebFetch'
    default:
      return name === '' ? 'Tool' : titleCase(name)
  }
}

/** A tool's name as a card shows it where its own says nothing more: `read_file` becomes `Read file`. */
function titleCase(name: string): string {
  const words = name.replace(/[_-]+/g, ' ').trim()
  return words === '' ? name : words.charAt(0).toUpperCase() + words.slice(1)
}

/** What came of a call for each file it changed, as attached in `result.result`. */
function editsIn(result: ChatViewToolResult | null): FileEdits[] {
  const { edits } = fieldsOf(result?.result)
  return Array.isArray(edits) ? (edits as FileEdits[]) : []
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

/** Differing texts of a change, by the names Grok Build's tools give them. */
function editPairs(given: Fields): { before: string; after: string }[] {
  const pairs: { before: string; after: string }[] = []
  const add = (before: unknown, after: unknown) => {
    const [old, next] = [textOf(before), textOf(after)]
    if (old !== next) pairs.push({ before: old, after: next })
  }
  const edits = given.edits
  if (Array.isArray(edits)) {
    for (const entry of listOf(edits))
      add(entry.old, entry.new ?? entry.newText ?? entry.replacement)
  }
  add(
    given.old_string ?? given.oldText ?? given.old_str ?? given.old ?? given.Target,
    given.new_string ?? given.newText ?? given.new_str ?? given.new ?? given.Replacement,
  )
  return pairs
}

/** The file a tool call is about, as its input names it. */
function fileOf(given: Fields): string | null {
  const file =
    textOf(given.file_path) ||
    textOf(given.path) ||
    textOf(given.filePath) ||
    textOf(given.file) ||
    textOf(given.target_file)
  return file === '' ? null : file
}

/** Arguments of a command, by the names tools give them. */
function commandOf(given: Fields): string {
  return (
    textOf(given.command) ||
    textOf(given.CommandLine) ||
    textOf(given.cmd) ||
    textOf(given.script) ||
    textOf(given.commandLine)
  )
}

/** Formats one recorded answer entry (a string or list of picked labels) for display. */
function formatAnswerValue(value: unknown): string {
  const texts = Array.isArray(value) ? value.map(textOf).filter(Boolean) : [textOf(value)]
  return texts.filter((text) => text !== 'Other' || texts.length === 1).join(', ')
}

/** Collects question answers from a map of `{ [question]: string | string[] }`. */
function collectAnswerMap(raw: unknown, map: Map<string, string>): void {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    map.set(key, formatAnswerValue(value))
  }
}

/**
 * A text as what the user reads of the answer to a question, by each question's
 * text: from structured `result.result.answers` first, else a JSON payload in
 * `result.text`, else Grok Build's `"Question"="Answer"` summary sentence.
 */
function answersFrom(result: ChatViewToolResult): Map<string, string> {
  const map = new Map<string, string>()
  collectAnswerMap(fieldsOf(result.result).answers, map)
  if (map.size > 0) return map
  try {
    const parsed: unknown = JSON.parse(result.text)
    collectAnswerMap(fieldsOf(parsed).answers, map)
    if (map.size > 0) return map
  } catch {
    // Plain-text summary from Grok Build; fall through to quoted-pair parsing.
  }
  const pairs = /"((?:\\.|[^"\\])+)"="((?:\\.|[^"\\])*)"/g
  for (const match of result.text.matchAll(pairs)) {
    const key = match[1]?.replace(/\\(.)/g, '$1') ?? ''
    const value = match[2]?.replace(/\\(.)/g, '$1') ?? ''
    if (key !== '') map.set(key, value)
  }
  return map
}

/** What a plan's result says of the words the user gave on it, where they wanted it changed. */
function planFeedbackOf(result: ChatViewToolResult | null): {
  approved: boolean
  words: string
} | null {
  if (result === null) return { approved: false, words: '' }
  try {
    const parsed = fieldsOf(JSON.parse(result.text))
    if (parsed.outcome === 'approved') return { approved: true, words: '' }
    if (parsed.outcome === 'cancelled') {
      return { approved: false, words: textOf(parsed.feedback).trim() }
    }
    if (parsed.outcome === 'abandoned') return { approved: false, words: '' }
  } catch {
    // Not JSON: the user's words are in the text, if any.
  }
  if (!result.isError) {
    return /approved/i.test(result.text)
      ? { approved: true, words: '' }
      : { approved: false, words: '' }
  }
  return { approved: false, words: '' }
}

/** What a call shows as in the chat view. */
function callsOf(
  { id, name: rawName, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
  busy: boolean,
): ToolCall[] {
  const given = fieldsOf(input)
  const meta = fieldsOf(result?.result)
  const named = grokToolName(rawName, textOf(given.kind))
  const rawText = result?.text ?? ''
  const isCommand = named === 'Bash' || named === 'Shell'
  const parsed =
    isCommand && result !== null ? exitIn(rawText, /\n*\[exit code: (\d+)\]\s*$/) : null
  const exit = typeof meta.exit === 'number' ? meta.exit : parsed === null ? null : parsed.exit
  const failed = result?.isError === true || (parsed !== null && exit !== null && exit !== 0)
  const output = outputParts(parsed === null ? rawText : parsed.output, failed)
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
  const file = fileOf(given)
  switch (named) {
    case 'Bash':
    case 'Shell': {
      const command = commandOf(given)
      const description =
        textOf(given.description) || textOf(given.toolSummary) || textOf(given.purpose)
      const language: ShellLanguage = meta.shell === 'ps1' ? 'ps1' : 'sh'
      return make(named === 'Shell' && language === 'ps1' ? 'PowerShell' : 'Bash', command, {
        parts: commandParts(
          { command, description },
          language,
          parsed === null ? rawText : parsed.output,
          failed,
          exit,
        ),
      })
    }
    case 'Read':
      return make('Read', file ?? '', {
        file,
        parts: failed ? output : outputParts(rawText, false),
      })
    case 'Edit': {
      const [edits] = editsIn(result)
      const wrong = failed ? output : []
      if (edits !== undefined) {
        return make('Edit', edits.path, {
          ...editedFile(edits),
          parts: [...editedFile(edits).parts, ...wrong],
        })
      }
      const pairs = editPairs(given)
      return make('Edit', file ?? '', {
        file,
        parts: [
          ...pairs.map(({ before, after }) => ({
            kind: 'edit' as const,
            name: file ?? '',
            before,
            after,
          })),
          ...wrong,
        ],
      })
    }
    case 'Write': {
      const [edits] = editsIn(result)
      const wrong = failed ? output : []
      if (edits !== undefined && edits.places.some(({ before }) => before !== '')) {
        return make('Edit', edits.path, {
          ...editedFile(edits),
          parts: [...editedFile(edits).parts, ...wrong],
        })
      }
      const content = textOf(given.content) || textOf(given.file_text) || textOf(given.text)
      return make('Write', file ?? '', {
        file,
        lines: result === null || failed ? null : newLines(content),
        parts: [
          ...(content === '' ? [] : [{ kind: 'code' as const, text: content, name: file ?? '' }]),
          ...wrong,
        ],
      })
    }
    case 'Delete': {
      const [edits] = editsIn(result)
      const wrong = failed ? output : []
      if (edits !== undefined) {
        return make('Delete', edits.path, {
          ...editedFile(edits),
          parts: [...editedFile(edits).parts, ...wrong],
        })
      }
      return make('Delete', file ?? '', { file, parts: wrong })
    }
    case 'ListDir': {
      const dir = textOf(given.path) || textOf(given.directory) || textOf(given.DirectoryPath)
      return make('ListDir', dir, { file: dir === '' ? null : dir })
    }
    case 'Grep':
    case 'Search':
      return make(named, given.pattern ?? given.query ?? given.regex, {
        parts: [...(Object.keys(given).length === 0 ? [] : [inputPart(given)]), ...output],
      })
    case 'Glob':
      return make('Glob', given.pattern ?? given.patterns ?? given.glob)
    case 'WebSearch': {
      const queries = Array.isArray(given.queries) ? given.queries.map(textOf) : []
      const text = queries.length > 0 ? queries.join(', ') : textOf(given.query)
      return make('Web search', text, {
        parts: failed ? output : rawText.trim() === '' ? [] : [{ kind: 'prose', text: rawText }],
      })
    }
    case 'WebFetch':
      return make('WebFetch', given.url, { parts: output })
    case 'Task': {
      const prompt = textOf(given.prompt) || textOf(given.instructions)
      const type = textOf(given.subagent_type) || textOf(given.role) || undefined
      const model = textOf(given.model) || undefined
      return make('Agent', textOf(given.description) || textOf(given.role) || prompt, {
        parts: [
          ...(prompt === '' ? [] : [{ kind: 'prose' as const, text: prompt }]),
          ...(rawText.trim() === '' ? [] : output),
        ],
        ...((type !== undefined || model !== undefined) && {
          subagent: { ...(type !== undefined && { type }), ...(model !== undefined && { model }) },
        }),
      })
    }
    case 'TodoWrite': {
      const items = Array.isArray(given.todos)
        ? given.todos
        : (given.steps ?? given.items ?? given.plan)
      const todos: Todo[] = listOf(items).map((todo) =>
        todoOf(todo.content ?? todo.title ?? todo.text ?? todo.step, todo.status),
      )
      return make('TodoWrite', '', failed ? {} : todoList(todos))
    }
    case 'AskUserQuestion': {
      // Asked as an ask card, the questions show there; in the rows they show once answered.
      if (result === null) return []
      const [first] = listOf(given.questions)
      return make('AskUserQuestion', first?.question)
    }
    case 'ExitPlanMode': {
      const plan = textOf(given.plan) || textOf(given.planContent)
      return make('ExitPlanMode', plan, {
        parts: [
          ...(plan === '' ? [] : [{ kind: 'prose' as const, text: plan }]),
          ...(failed ? output : []),
        ],
      })
    }
    default: {
      const [edits] = editsIn(result)
      if (edits !== undefined) {
        return make('Edit', edits.path, {
          ...editedFile(edits),
          parts: [...editedFile(edits).parts, ...(failed ? output : [])],
        })
      }
      const fallbackTitle = textOf(meta.title)
      return make(toolName(rawName), subjectOf(given) || fallbackTitle, {
        parts: [...(Object.keys(given).length === 0 ? [] : [inputPart(given)]), ...output],
      })
    }
  }
}

/** The plan the session asks to go by; `null` for any other call, and for one that went wrong without a plan. */
function planOf(
  { name, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
): PlanCall | null {
  const given = fieldsOf(input)
  const tool = grokToolName(name, textOf(given.kind))
  if (tool !== 'ExitPlanMode') return null
  const text = textOf(given.plan) || textOf(given.planContent)
  const decision = planFeedbackOf(result)
  if (decision === null) return null
  return { text, approved: decision.approved }
}

/** The questions the session asks, by what its tool is given; `null` for any other call. */
function questionsOf(
  { name, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
): AnsweredQuestions | null {
  const given = fieldsOf(input)
  if (grokToolName(name, textOf(given.kind)) !== 'AskUserQuestion') return null
  const questions = questionsIn(given)
  if (questions.length === 0) return null
  if (result === null) return { questions, answers: null }
  const answers = answersFrom(result)
  if (answers.size === 0) {
    return result.isError ? unanswered(questions) : { questions, answers: questions.map(() => '') }
  }
  return {
    questions,
    answers: listOf(given.questions).map(({ question }) => answers.get(textOf(question)) ?? ''),
  }
}

/** The user's words on a plan, where the call's result has them. */
function planWords(result: ChatViewToolResult): string {
  const decision = planFeedbackOf(result)
  return decision === null || decision.approved ? '' : decision.words
}

/**
 * The conversation of `rows`: what the user and Grok Build wrote, what it
 * thought, and in between the tool calls it made one after the other, each
 * with what came of it. While `busy`, a call nothing came of yet runs.
 */
export function grokItems(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[] {
  return itemsOf(rows, {
    message: (id, text) => ({ kind: 'message', id, text }),
    calls: (use, result) => callsOf(use, result, busy),
    plan: planOf,
    questions: questionsOf,
    words: ({ name, input }, result) =>
      grokToolName(name, textOf(fieldsOf(input).kind)) === 'ExitPlanMode' ? planWords(result) : '',
  })
}

/** What Grok Build asks, as the chat view shows it. */
export function grokAskCard({ id, tool, input, suggestions }: ChatViewAsk): AskCard {
  const [first] = listOf(input.questions)
  if (asksQuestions({ tool }) && first !== undefined) {
    const passes = first.current !== undefined
    return { kind: 'questions', questions: questionsIn(input), ...(passes && { passes }) }
  }
  if (tool === 'exit_plan_mode') return planCard({ input })
  const given = fieldsOf(input.given)
  const calls = callsOf({ id: String(id), name: tool, input: given }, null, false).flatMap(perFile)
  const alwaysOption = listOf(suggestions).find(({ kind }) => kind === 'allow_always')
  const always: AlwaysAllowed | null =
    alwaysOption === undefined
      ? null
      : {
          kind: 'these',
          these: [textOf(alwaysOption.name) || toolName(tool)],
          session: true,
        }
  return {
    kind: 'approval',
    calls: calls.map((call) => ({
      ...call,
      parts: [...call.parts, ...unsaidParts(call, given)],
    })),
    always,
  }
}
