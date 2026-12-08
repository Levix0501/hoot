// What the info bar under a Claude Code session shows, as Hoot's plugin for
// Claude Code reports it (see resources/claude-code-plugin/hooks/info-bar.ts,
// which keeps its own copy of these types, as Claude Code loads it alone).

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

/** What the info bar of a Claude Code session shows, as far as the session goes. */
export interface InfoBarReport {
  /** The model the session runs, by its id; `null` before Claude Code says. */
  model: string | null
  /** That model's name as Claude Code shows it, such as `Opus 5.5`, where Claude Code gives one. */
  modelLabel: string | null
  /** The effort level of the session's last request, such as `high`; `null` before its first. */
  effort: string | null
  /**
   * How full the context window is, in percent, as Claude Code's status line
   * counts it; `null` before the conversation's first answer.
   */
  context: number | null
  /** The tools the session's own agent is running, the first started first. */
  tools: RunningTool[]
  /** The session's todo list, while it has todos left; `null` when it has none, or it cannot be told. */
  todos: TodoProgress | null
}

/** The longest text taken from a report, in UTF-16 code units; the bar shows far less. */
const MAX_TEXT_LENGTH = 500

/** The most running tools taken from a report. */
const MAX_TOOLS = 50

type Fields = Readonly<Record<string, unknown>>

function fieldsOf(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value.slice(0, MAX_TEXT_LENGTH) : null
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

function runningTool(value: unknown): RunningTool | null {
  const fields = fieldsOf(value)
  const name = textOrNull(fields?.name)
  const startedAt = fields?.startedAt
  if (fields === null || name === null || typeof startedAt !== 'number') return null
  if (!Number.isFinite(startedAt)) return null
  const target = typeof fields.target === 'string' ? fields.target.slice(0, MAX_TEXT_LENGTH) : ''
  return { name, target, startedAt }
}

function todoProgress(value: unknown): TodoProgress | null {
  const fields = fieldsOf(value)
  const done = count(fields?.done)
  const total = count(fields?.total)
  if (fields === null || done === null || total === null || total === 0 || done > total) {
    return null
  }
  return { text: textOrNull(fields.text), done, total }
}

/**
 * A report as the plugin wrote it, from its JSON, with what Hoot cannot take
 * left out: a field of the wrong kind is taken for unknown, a tool or todo
 * list that makes no sense for none. `null` for anything but an object.
 */
export function parseInfoBarReport(value: unknown): InfoBarReport | null {
  const fields = fieldsOf(value)
  if (fields === null) return null
  const context = fields.context
  const tools = Array.isArray(fields.tools) ? fields.tools.slice(0, MAX_TOOLS) : []
  return {
    model: textOrNull(fields.model),
    modelLabel: textOrNull(fields.modelLabel),
    effort: textOrNull(fields.effort),
    context:
      typeof context === 'number' && Number.isFinite(context)
        ? Math.min(100, Math.max(0, context))
        : null,
    tools: tools.flatMap((tool) => runningTool(tool) ?? []),
    todos: todoProgress(fields.todos),
  }
}
