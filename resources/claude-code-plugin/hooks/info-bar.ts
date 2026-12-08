// Hoot's plugin for Claude Code, which tells Hoot what the info bar under a
// Claude Code session of Hoot's shows: the model the session runs and its
// effort level, how full its context window is, the tools its agent is running
// and how far its todo list is. Hoot gives it to every Claude Code session it
// starts, with --plugin-dir, and Claude Code runs it in the session's own
// process, as a mod. Each time any of that changes, it writes all of it, as
// JSON, to the file HOOT_INFO_BAR_FILE names, which Hoot reads while the bar
// shows. It shows nothing and changes nothing in Claude Code, and in a Claude
// Code that runs it without that variable it does nothing at all. It hooks no
// event Claude Code 2.1.295, the oldest Claude Code Hoot runs, does not have:
// a mod that names one fails to load there, and says so in the session.

/** The variable that names the file the plugin writes, in the Claude Code sessions Hoot starts. */
export const INFO_BAR_FILE = 'HOOT_INFO_BAR_FILE'

/** Where a todo stands. */
export type TodoStatus = 'pending' | 'in_progress' | 'completed'

/** A tool the session's own agent is running, rather than one of its subagents. */
export interface RunningTool {
  /** The tool's name, as Claude Code gives it: `Bash`, `Edit`, `mcp__server__tool`. */
  name: string
  /** What it works on, such as a command or the name of a file; empty for a tool that names nothing. */
  target: string
  /** When it started, in milliseconds since the Unix epoch. */
  startedAt: number
}

/** How far a todo list is, while it has todos left. */
export interface TodoProgress {
  /** The todo in progress, by what it says; `null` while none is. */
  text: string | null
  /** How many are done, and how many there are. */
  done: number
  total: number
}

/** What the plugin writes to the file: what the info bar shows, as far as the session goes. */
export interface InfoBarReport {
  /** The model the session runs, by its id; `null` before Claude Code says. */
  model: string | null
  /** That model's name as Claude Code shows it, such as `Opus 5.5`, where Claude Code gives one. */
  modelLabel: string | null
  /** The effort level of the session's last request, such as `high`; `null` before its first. */
  effort: string | null
  /**
   * How full the context window is, in percent of the part of it that counts
   * towards compacting the conversation, as Claude Code's status line and
   * `/context` count it; `null` before the conversation's first answer.
   */
  context: number | null
  /** The tools the session's own agent is running, the first started first. */
  tools: RunningTool[]
  /** The session's todo list, while it has todos left; `null` when it has none, or the plugin cannot tell. */
  todos: TodoProgress | null
}

/** The longest `target` written, in UTF-16 code units; the bar shows far less. */
const MAX_TARGET_LENGTH = 200

/** A tool call's arguments, as far as the plugin reads them. */
type ToolInput = Readonly<Record<string, unknown>>

function textOf(input: ToolInput, key: string): string {
  const value = input[key]
  return typeof value === 'string' ? value : ''
}

/** The last segment of a path, with `/` or `\` between segments. */
function baseName(file: string): string {
  return file.split(/[\\/]/).findLast((segment) => segment !== '') ?? ''
}

/** The host a URL names, or the URL as it is when it is none. */
function hostOf(url: string): string {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

/**
 * What a tool call works on, by its tool: a command's first line, the name of
 * a file, a pattern, the host of a page, a search, a subagent's task or a
 * skill. Empty for any other tool, and for one whose arguments name none.
 */
export function toolTarget(name: string, input: ToolInput): string {
  let target = ''
  switch (name) {
    case 'Bash':
      target = textOf(input, 'command').trim().split('\n')[0] ?? ''
      break
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
      target = baseName(textOf(input, 'file_path'))
      break
    case 'NotebookEdit':
      target = baseName(textOf(input, 'notebook_path'))
      break
    case 'Grep':
    case 'Glob':
      target = textOf(input, 'pattern')
      break
    case 'WebFetch':
      target = hostOf(textOf(input, 'url'))
      break
    case 'WebSearch':
      target = textOf(input, 'query')
      break
    case 'Agent':
    case 'Task':
      target = textOf(input, 'description')
      break
    case 'Skill':
      target = textOf(input, 'skill')
      break
  }
  return target.trim().slice(0, MAX_TARGET_LENGTH)
}

/** A todo, as the plugin keeps it. */
interface Todo {
  text: string
  status: TodoStatus
}

function isTodoStatus(value: unknown): value is TodoStatus {
  return value === 'pending' || value === 'in_progress' || value === 'completed'
}

/** How far a list of todos is; `null` when it is empty or done. */
export function todoProgress(todos: readonly Todo[]): TodoProgress | null {
  const done = todos.filter((todo) => todo.status === 'completed').length
  if (done === todos.length) return null
  const current = todos.find((todo) => todo.status === 'in_progress')
  return { text: current?.text ?? null, done, total: todos.length }
}

/** What answering a tool call came to, as `next` resolves it, as far as the plugin reads it. */
interface ToolAnswer {
  deny?: unknown
  isError?: unknown
  result?: unknown
}

/** The id `TaskCreate` gave the task it created, as its answer tells. */
function createdTaskId(answer: ToolAnswer): string | null {
  const result = answer.result
  if (typeof result !== 'object' || result === null) return null
  const task = (result as { task?: unknown }).task
  if (typeof task !== 'object' || task === null) return null
  const id = (task as { id?: unknown }).id
  return typeof id === 'string' && id !== '' ? id : null
}

/**
 * What the plugin knows of the session, which it writes as an
 * `InfoBarReport`. A session keeps its todos one of two ways, by its version
 * and settings: a whole list at a time with `TodoWrite`, or as tasks that
 * `TaskCreate` and `TaskUpdate` make and change one at a time. A task list
 * made before the plugin was loaded, as that of a conversation resumed, is
 * one it cannot tell: once an update names a task it does not know, it tells
 * no progress of that list.
 */
export class InfoBarState {
  model: string | null = null
  modelLabel: string | null = null
  effort: string | null = null
  context: number | null = null
  private readonly tools = new Map<string, RunningTool>()
  private todoList: Todo[] = []
  private readonly tasks = new Map<string, Todo>()
  /** Whether a task update named a task the plugin does not know. */
  private tasksUnknown = false

  report(): InfoBarReport {
    const usesTasks = this.tasks.size > 0 || this.tasksUnknown
    return {
      model: this.model,
      modelLabel: this.modelLabel,
      effort: this.effort,
      context: this.context,
      tools: [...this.tools.values()],
      todos: usesTasks
        ? this.tasksUnknown
          ? null
          : todoProgress([...this.tasks.values()])
        : todoProgress(this.todoList),
    }
  }

  /** A tool call of the session's own agent starts. */
  toolStarted(id: string, name: string, input: ToolInput, now: number): void {
    this.tools.set(id, { name, target: toolTarget(name, input), startedAt: now })
  }

  /**
   * A tool call ended, answered with `answer`: what it ran is no longer
   * running, and a call to one of the todo tools that went through changes
   * the todos. A subagent's task calls change the session's tasks too.
   */
  toolEnded(
    id: string,
    name: string,
    input: ToolInput,
    answer: ToolAnswer,
    subagent: boolean,
  ): void {
    this.tools.delete(id)
    if (answer.deny !== undefined || answer.isError === true) return
    if (name === 'TodoWrite' && !subagent) {
      const todos = input.todos
      if (!Array.isArray(todos)) return
      this.todoList = todos.flatMap((todo: unknown) => {
        if (typeof todo !== 'object' || todo === null) return []
        const { content, status } = todo as { content?: unknown; status?: unknown }
        return typeof content === 'string' && isTodoStatus(status)
          ? [{ text: content, status }]
          : []
      })
    } else if (name === 'TaskCreate') {
      const taskId = createdTaskId(answer)
      if (taskId !== null)
        this.tasks.set(taskId, { text: textOf(input, 'subject'), status: 'pending' })
    } else if (name === 'TaskUpdate') {
      const taskId = textOf(input, 'taskId')
      const task = this.tasks.get(taskId)
      if (task === undefined) {
        this.tasksUnknown = true
        return
      }
      const status = input.status
      if (status === 'deleted') this.tasks.delete(taskId)
      else if (isTodoStatus(status)) task.status = status
      const subject = textOf(input, 'subject')
      if (subject !== '') task.text = subject
    }
  }

  /** The conversation starts over, as `/clear` makes it: what it ran and its todos go with it. */
  clear(): void {
    this.context = null
    this.tools.clear()
    this.todoList = []
    this.tasks.clear()
    this.tasksUnknown = false
  }
}

/** What the plugin reads of `$.session.usage()`, with or without its breakdown. */
interface SessionUsage {
  /** When the conversation began, which `/clear` sets again. */
  startedAt?: number
  context?: {
    tokens?: number
    percent?: number
    breakdown?: { percentage?: number; modelLabel?: string }
  }
}

/** The part of Claude Code's mods API the plugin calls. */
interface Api {
  env: { get(name: string): Promise<string | undefined> | string | undefined }
  fs: { write(path: string, text: string): Promise<unknown> }
  session: {
    model(): Promise<string>
    usage(args?: { breakdown: 'summary' }): Promise<SessionUsage>
  }
}

type Next<E, R> = (event: E) => R

/** A `tool.call` event, as far as the plugin reads it: the tool's own arguments beside these. */
interface ToolCallEvent extends ToolInput {
  tool?: unknown
  tool_use_id?: unknown
  /** Set in a subagent's call, absent in a call of the session's own agent. */
  agentId?: unknown
}

/** A `turn.step` event, as far as the plugin reads it. */
interface TurnStepEvent {
  effort?: unknown
  /** Set in a subagent's request, absent in one of the session's own agent. */
  agentId?: unknown
}

type Hook<E, R> = ($: Api, event: E, next: Next<E, R>) => R
type StreamHook<E> = (
  $: Api,
  event: E,
  next: Next<E, AsyncIterable<unknown>>,
) => AsyncGenerator<unknown, unknown, unknown>

interface On {
  (event: 'session.start', hook: Hook<unknown, Promise<unknown>>): void
  (event: 'session.measure', hook: Hook<unknown, Promise<unknown>>): void
  (event: 'turn.step', hook: StreamHook<TurnStepEvent>): void
  (event: 'tool.call', hook: Hook<ToolCallEvent, Promise<ToolAnswer>>): void
}

/** What the plugin reads of the context window, as `$.session.usage()` tells it. */
interface ContextReading {
  /** When the conversation began; `null` where Claude Code does not say. */
  startedAt: number | null
  /**
   * How full the window is, as Claude Code's status line counts it: against
   * the part of the window that counts towards compacting, which only the
   * breakdown tells, or without one, against the whole window.
   */
  percent: number | null
  /** The model's name as Claude Code shows it, where the breakdown gives one. */
  label: string | null
}

async function readContext($: Api): Promise<ContextReading> {
  const usage = await $.session.usage({ breakdown: 'summary' })
  const context = usage.context
  const breakdown = context?.breakdown
  return {
    startedAt: usage.startedAt ?? null,
    percent:
      context?.tokens === undefined ? null : (breakdown?.percentage ?? context.percent ?? null),
    label: breakdown?.modelLabel ?? null,
  }
}

// What the plugin knows and has written, for the session it runs in. Claude
// Code takes `$` only in a hook, or in a function declared at the top of the
// file that a hook passes it to, so these are the module's own.
const state = new InfoBarState()
/** The file the plugin writes; `null` in a session Hoot did not start, `undefined` before it looked. */
let file: string | null | undefined
/** What the plugin wrote last. */
let written = ''
/** When the conversation began, as the plugin last read it. */
let startedAt: number | null = null
/** The write under way, which the next waits for, so that the file ends with the last. */
let writing: Promise<void> = Promise.resolve()

/** The file the plugin writes; `null` in a session Hoot did not start. */
async function infoBarFile($: Api): Promise<string | null> {
  file ??= (await $.env.get('HOOT_INFO_BAR_FILE')) || null
  return file
}

/** Writes `text` to `path` once the write `before` is done. */
async function writeAfter(
  $: Api,
  before: Promise<void>,
  path: string,
  text: string,
): Promise<void> {
  await before
  try {
    await $.fs.write(path, text)
  } catch {
    // The next change writes again.
  }
}

/** Writes what the plugin knows, when it changed, once the writes before are done. */
async function save($: Api): Promise<void> {
  const text = JSON.stringify(state.report())
  if (file === null || file === undefined || text === written) return
  written = text
  const write = writeAfter($, writing, file, text)
  writing = write
  await write
}

/**
 * Reads the session's model and the context window again: as the session
 * starts, as each request goes out and after each answer. A conversation
 * that began again, as `/clear` begins it, starts over without the todos of
 * the one before.
 */
async function measure($: Api): Promise<void> {
  try {
    state.model = (await $.session.model()) || state.model
    const reading = await readContext($)
    if (startedAt !== null && reading.startedAt !== null && reading.startedAt !== startedAt) {
      state.clear()
    }
    startedAt = reading.startedAt ?? startedAt
    state.context = reading.percent
    if (reading.label !== null) state.modelLabel = reading.label
  } catch {
    // What the plugin knew stays.
  }
}

/**
 * A request of the session's own agent goes out: what the bar shows takes its
 * effort level, and the context window as far as the conversation went.
 */
async function step($: Api, event: TurnStepEvent): Promise<void> {
  try {
    if (event.agentId !== undefined || (await infoBarFile($)) === null) return
    const effort = event.effort
    state.effort = typeof effort === 'string' || typeof effort === 'number' ? String(effort) : null
    await measure($)
    await save($)
  } catch {
    // The bar shows what it can.
  }
}

export function register(on: On): void {
  on('session.start', async ($, event, next) => {
    const answer = await next(event)
    try {
      if ((await infoBarFile($)) !== null) {
        await measure($)
        await save($)
      }
    } catch {
      // The bar shows what it can.
    }
    return answer
  })

  on('session.measure', async ($, event, next) => {
    try {
      if ((await infoBarFile($)) !== null) {
        await measure($)
        await save($)
      }
    } catch {
      // The bar shows what it can.
    }
    return next(event)
  })

  on('turn.step', async function* ($, event, next) {
    // Beside the request, which it does not hold up.
    const stepping = step($, event)
    const result = yield* next(event)
    await stepping
    return result
  })

  on('tool.call', async ($, event, next) => {
    const id = typeof event.tool_use_id === 'string' ? event.tool_use_id : null
    const name = typeof event.tool === 'string' ? event.tool : null
    const subagent = event.agentId !== undefined
    if (id === null || name === null || (await infoBarFile($).catch(() => null)) === null) {
      return next(event)
    }
    if (!subagent) {
      state.toolStarted(id, name, event, Date.now())
      await save($)
    }
    let answer: ToolAnswer = { deny: 'unanswered' }
    try {
      answer = await next(event)
      return answer
    } finally {
      state.toolEnded(id, name, event, answer, subagent)
      await save($)
    }
  })
}
