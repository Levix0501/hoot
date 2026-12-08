import type { InfoBarReport, RunningTool, TodoProgress } from '../../shared/info-bar'

/**
 * A Claude model's id as Claude Code names the model, such as `Opus 5.5` for
 * `claude-opus-5-5`; any other id as it is.
 */
export function claudeModelName(id: string): string {
  const match =
    /^claude-(fable|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[[^\]]*\])?$/.exec(id)
  if (match === null) return id
  const [, family = '', major = '', minor] = match
  const name = `${family.charAt(0).toUpperCase()}${family.slice(1)}`
  return minor === undefined ? `${name} ${major}` : `${name} ${major}.${minor}`
}

/** The name the bar gives the session's model: Claude Code's own where it gives one; `null` before it says. */
export function modelName(report: InfoBarReport): string | null {
  if (report.modelLabel !== null) return report.modelLabel
  return report.model === null ? null : claudeModelName(report.model)
}

/** What the bar shows of what the session's agent does. */
export type ShownActivity =
  | { kind: 'tool'; tool: RunningTool }
  | { kind: 'todos'; todos: TodoProgress }
  | null

/** How long a tool runs before the bar shows it in place of the todo list's progress. */
export const TOOL_SHOWN_AFTER_MS = 1_000

/**
 * What the bar shows of what the session's agent does at `now`: the tool it
 * has run longest, unless it has a todo list and that tool started less than
 * `TOOL_SHOWN_AFTER_MS` ago, so that the quick ones do not flicker over the
 * list's progress; else the list's progress, while it has todos left.
 */
export function shownActivity(report: InfoBarReport, now: number): ShownActivity {
  const tool = report.tools[0]
  if (
    tool !== undefined &&
    (report.todos === null || now - tool.startedAt >= TOOL_SHOWN_AFTER_MS)
  ) {
    return { kind: 'tool', tool }
  }
  return report.todos === null ? null : { kind: 'todos', todos: report.todos }
}

/** The color of the context meter's fill: amber from 70 percent, red from 90. */
export function contextFill(percent: number): string {
  if (percent >= 90) return 'bg-red-500'
  if (percent >= 70) return 'bg-amber-500'
  return 'bg-foreground/45'
}
