/**
 * Antigravity CLI's conversation as a chat view shows it: what the rows
 * Hoot's ACP session program (see src/acp/antigravity.ts) makes of `agy acp`
 * updates are to the reader, what it asks to be allowed or chosen, and how
 * the user's answer maps back to the protocol.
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
  Todo,
  ToolCall,
  ToolPart,
} from './chat-view'
import {
  changedLines,
  commandParts,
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
  type ShellLanguage,
  subjectOf,
  textOf,
  todoList,
  toolName,
  unsaidParts,
} from './conversation-parts'

/**
 * Normalizes a file path reported by `agy acp`: on Windows, completed tool
 * updates and diff blocks often prefix drive paths with a leading slash
 * (e.g. `/C:/Users/...`).
 */
export function normalizeAntigravityPath(filePath: string): string {
  const trimmed = filePath.trim()
  return /^\/[A-Za-z]:[\\/]/.test(trimmed) ? trimmed.slice(1) : trimmed
}

/** A diff block emitted in an ACP `tool_call` / `tool_call_update` content list. */
export interface AntigravityDiff {
  path: string
  oldText?: string | null
  newText: string
}

/** Computes per-file edit summaries and diff snippets from ACP diff content blocks. */
export function antigravityEditsOf(diffs: readonly AntigravityDiff[]): FileEdits[] {
  const files = new Map<string, FileEdits>()
  for (const diff of diffs) {
    const name = normalizeAntigravityPath(diff.path)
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

/** Antigravity's step statuses as Hoot's todo statuses. */
const STEP_STATUS: Readonly<Record<string, Todo['status'] | undefined>> = {
  in_progress: 'now',
  done: 'done',
  completed: 'done',
  skipped: 'dropped',
  failed: 'dropped',
  cancelled: 'dropped',
}

/** PascalCase fields Antigravity tools use for their subject, before generic lowercase ones. */
const ANTIGRAVITY_SUBJECTS = [
  'CommandLine',
  'toolSummary',
  'Path',
  'DirectoryPath',
  'SearchDirectory',
  'Pattern',
  'Query',
  'Url',
  'Role',
  'Description',
  'Prompt',
  'ScriptPath',
]

function antigravitySubject(given: Fields, fallback = ''): string {
  const pascal = ANTIGRAVITY_SUBJECTS.map((key) => textOf(given[key])).find(
    (text) => text.trim() !== '',
  )
  return pascal ?? (subjectOf(given) || fallback)
}

/** Header `run_command` prepends to command output. */
const COMMAND_HEADER =
  /^Command exited with code (\d+)\.\r?\n\r?\n(?:Command output:\r?\n|No output from the command\.)?/

/** Header `read_file` prepends to file contents. */
const READ_HEADER = /^Showing lines \d+-\d+ of \d+\r?\n/

/** Parses `run_command` output and exit code from tool result text and structured metadata. */
function parseCommandOutput(text: string, meta: Fields): { output: string; exit: number | null } {
  const metaExit = typeof meta.exit === 'number' ? meta.exit : null
  const match = COMMAND_HEADER.exec(text)
  if (match === null) return { output: text, exit: metaExit }
  const exit = metaExit ?? Number(match[1])
  return { output: text.slice(match[0].length), exit }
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

/** Code to show for a file, if non-empty. */
function codeParts(text: unknown, name: string): ToolPart[] {
  return textOf(text) === '' ? [] : [{ kind: 'code', text: textOf(text), name }]
}

/** Questions from a local slash-command picker ask (such as `/model`, `/effort`, `/mode`). */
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

/** What a call shows as in the chat view. */
function callsOf(
  { id, name: tool, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
  busy: boolean,
): ToolCall[] {
  const given = fieldsOf(input)
  const meta = fieldsOf(result?.result)
  const rawText = result?.text ?? ''
  const isCommand = tool === 'run_command'
  const parsedCommand = isCommand ? parseCommandOutput(rawText, meta) : null
  const failed =
    result?.isError === true ||
    (parsedCommand !== null && parsedCommand.exit !== null && parsedCommand.exit !== 0)
  const output = outputParts(rawText, failed)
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
  const rawFile = textOf(given.Path) || textOf(given.path) || textOf(given.file_path)
  const file = rawFile === '' ? null : normalizeAntigravityPath(rawFile)

  switch (tool) {
    case 'run_command': {
      const command = textOf(given.CommandLine) || textOf(given.command)
      const description = textOf(given.toolSummary) || textOf(given.description)
      const language: ShellLanguage = meta.shell === 'ps1' ? 'ps1' : 'sh'
      const name = language === 'ps1' ? 'PowerShell' : 'Shell'
      const { output: said, exit } = parsedCommand!
      return make(name, command, {
        parts: commandParts({ command, description }, language, said, failed, exit),
      })
    }
    case 'read_file':
      return make('Read', file, {
        file,
        parts: failed ? output : outputParts(rawText.replace(READ_HEADER, ''), false),
      })
    case 'edit_file': {
      const [edits] = editsIn(result)
      const wrong = failed ? output : []
      if (edits !== undefined) {
        return make('Edit', edits.path, {
          ...editedFile(edits),
          parts: [...editedFile(edits).parts, ...wrong],
        })
      }
      const pairs = Array.isArray(given.Edits)
        ? listOf(given.Edits)
        : [{ Target: given.Target, Replacement: given.Replacement }]
      const parts: ToolPart[] = pairs.flatMap(({ Target, Replacement }) => {
        const [before, after] = [textOf(Target), textOf(Replacement)]
        return before === after ? [] : [{ kind: 'edit' as const, name: file ?? '', before, after }]
      })
      return make('Edit', file, { file, parts: [...parts, ...wrong] })
    }
    case 'write_file': {
      const [edits] = editsIn(result)
      const wrong = failed ? output : []
      if (edits !== undefined && edits.places.some(({ before }) => before !== '')) {
        return make('Edit', edits.path, {
          ...editedFile(edits),
          parts: [...editedFile(edits).parts, ...wrong],
        })
      }
      const content = textOf(given.Content) || textOf(given.content)
      return make('Write', file, {
        file,
        lines: result === null || failed ? null : newLines(content),
        parts: [...codeParts(content, file ?? ''), ...wrong],
      })
    }
    case 'search_web': {
      const text = rawText.trim()
      return make('Web search', given.query, {
        parts: failed ? output : text === '' ? [] : [{ kind: 'prose', text }],
      })
    }
    case 'read_url_content':
    case 'fetch_url':
      return make('WebFetch', given.Url ?? given.url)
    case 'find_by_name':
      return make('Glob', given.Pattern ?? given.pattern ?? given.SearchDirectory)
    case 'grep_search':
      return make('Grep', given.Query ?? given.query ?? given.pattern)
    case 'list_dir': {
      const dir = normalizeAntigravityPath(textOf(given.DirectoryPath) || textOf(given.path))
      return make('List', dir)
    }
    case 'update_steps': {
      const todos: Todo[] = listOf(given.steps).map(({ title, status: stepStatus }) => ({
        text: textOf(title).trim(),
        status: STEP_STATUS[textOf(stepStatus)] ?? 'open',
      }))
      return make('TodoWrite', '', failed ? {} : todoList(todos))
    }
    case 'invoke_subagent': {
      const prompt = textOf(given.Prompt)
      return make('Agent', textOf(given.Role) || prompt, {
        parts: [
          ...(prompt === '' ? [] : [{ kind: 'prose' as const, text: prompt }]),
          ...(rawText.trim() === '' ? [] : output),
        ],
      })
    }
    case 'run_workflow':
      return make('Agent', textOf(given.Description) || textOf(given.ScriptPath))
    case 'ask_question': {
      // `agy acp` prints the formatted question right after as an assistant message chunk;
      // hide the raw tool card while it waits for the user's reply.
      if (result === null) return []
      const [first] = listOf(given.questions)
      return make('AskUserQuestion', first?.question)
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
      return make(toolName(tool), antigravitySubject(given, fallbackTitle), {
        parts: [...(Object.keys(given).length === 0 ? [] : [inputPart(given)]), ...output],
      })
    }
  }
}

/**
 * The conversation of `rows`: what the user and Antigravity wrote, what it
 * thought, and in between the tool calls it made one after the other, each
 * with what came of it. While `busy`, a call nothing came of yet runs.
 */
export function antigravityItems(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[] {
  return itemsOf(rows, {
    message: (id, text) => ({ kind: 'message', id, text }),
    calls: (use, result) => callsOf(use, result, busy),
  })
}

/** What Antigravity asks, as the chat view shows it. */
export function antigravityAskCard({ id, tool, input, suggestions }: ChatViewAsk): AskCard {
  const [first] = listOf(input.questions)
  if (tool === 'choice' && first !== undefined) {
    const passes = first.current !== undefined
    return { kind: 'questions', questions: questionsIn(input), ...(passes && { passes }) }
  }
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

/** Maps the user's chat-view answer back to what `AntigravitySession` expects. */
export function antigravityAnswer(ask: ChatViewAsk, answer: ChatViewAnswer): unknown {
  if (ask.tool === 'choice') {
    if (!answer.allow) return null
    const questions = questionsIn(ask.input)
    const ids = listOf(ask.input.questions).map(({ id }) => textOf(id))
    return {
      answers: questions.map((question, index) => {
        const { labels, own } = pickedIn(question, answer.answers?.[question.question] ?? '')
        return {
          id: ids[index] ?? '',
          selected: labels,
          ...(own !== '' && { custom: own }),
        }
      }),
    }
  }
  if (!answer.allow) return 'reject_once'
  return answer.always === true ? 'allow_always' : 'allow_once'
}
