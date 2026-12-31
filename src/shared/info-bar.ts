// What the info bar under a Claude Code session shows, as Hoot's plugin for
// Claude Code reports it (see resources/claude-code-plugin/hooks/info-bar.ts,
// which keeps its own copy of these types, as Claude Code loads it alone).

/** How full a context window is, as Claude Code's status line counts it. */
export interface ContextFill {
  /**
   * In percent of the part of the window that counts towards compacting the
   * conversation, as `/context` counts it too.
   */
  percent: number
  /** The tokens in it: those its last answer was answered over. */
  tokens: number
  /** How many tokens the part of the window has that it is in percent of; `null` where that is not told. */
  window: number | null
}

/** What the info bar of a Claude Code session shows, as far as the session goes. */
export interface InfoBarReport {
  /** The model the session runs, by its id; `null` before Claude Code says. */
  model: string | null
  /** That model's name as Claude Code shows it, such as `Opus 5.5`, where Claude Code gives one. */
  modelLabel: string | null
  /**
   * The effort level of the session's last request, such as `high`, `null`
   * for a model that takes none; before its first, the one Hoot started the
   * session at, where Hoot picked one, else `null`.
   */
  effort: string | null
  /** How full the context window is; `null` before the conversation's first answer. */
  context: ContextFill | null
}

/** The longest text taken from a report, in UTF-16 code units; the bar shows far less. */
const MAX_TEXT_LENGTH = 500

type Fields = Readonly<Record<string, unknown>>

function fieldsOf(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value.slice(0, MAX_TEXT_LENGTH) : null
}

/** A context window's fill, with its percent kept within 0 and 100; `null` for one that makes no sense. */
function contextFill(value: unknown): ContextFill | null {
  const fields = fieldsOf(value)
  const percent = fields?.percent
  const tokens = fields?.tokens
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return null
  if (typeof tokens !== 'number' || !Number.isInteger(tokens) || tokens < 0) return null
  const window = Number.isInteger(fields?.window) ? (fields!.window as number) : null
  return { percent: Math.min(100, Math.max(0, percent)), tokens, window }
}

/**
 * A report as the plugin wrote it, from its JSON, with what Hoot cannot take
 * left out: a field of the wrong kind is taken for unknown. `null` for
 * anything but an object.
 */
export function parseInfoBarReport(value: unknown): InfoBarReport | null {
  const fields = fieldsOf(value)
  if (fields === null) return null
  return {
    model: textOrNull(fields.model),
    modelLabel: textOrNull(fields.modelLabel),
    effort: textOrNull(fields.effort),
    context: contextFill(fields.context),
  }
}
