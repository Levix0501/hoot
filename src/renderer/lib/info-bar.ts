import { currentLanguage } from '../../shared/i18n/messages'
import type { ContextFill, InfoBarReport } from '../../shared/info-bar'
import type { SystemMemory } from '../../shared/usage'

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

/** What the bar shows, all of it together. */
export interface InfoBarContents {
  model: string
  /** `null` for a model that takes none, and while it is not known (see `InfoBarReport.effort`). */
  effort: string | null
  context: ContextFill
  /** The computer's memory in use: in percent of all of it, and in bytes. */
  memory: { percent: number; used: number }
}

/**
 * What the bar shows of a session's report and the computer's memory: all
 * of it once the model and the memory are known, else nothing, so that its
 * chips show together rather than one after another. The context counts as
 * empty before the conversation's first answer.
 */
export function infoBarContents(
  report: InfoBarReport | null,
  memory: SystemMemory | null,
): InfoBarContents | null {
  const model = report === null ? null : modelName(report)
  if (report === null || model === null || memory === null || memory.total <= 0) return null
  return {
    model,
    effort: report.effort,
    context: report.context ?? { percent: 0, tokens: 0, window: null },
    memory: { percent: (memory.used / memory.total) * 100, used: memory.used },
  }
}

/** A count of tokens, in thousands, or in millions from a million: `0k`, `136k`, `1.2M`. */
export function formatTokens(tokens: number): string {
  // From what would round to 1000k.
  if (tokens >= 999_500) {
    const millions = new Intl.NumberFormat(currentLanguage(), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })
    return `${millions.format(tokens / 1_000_000)}M`
  }
  return `${Math.round(tokens / 1_000)}k`
}

/** A count of tokens that begins at none, such as `650` or `3.1k`. */
export function formatFewTokens(tokens: number): string {
  if (tokens < 1_000) return String(tokens)
  const thousands = new Intl.NumberFormat(currentLanguage(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  return `${thousands.format(tokens / 1_000)}k`
}

/** How full a meter is, as its color tells: `high` turns it amber, `full` red. */
export type MeterLevel = 'normal' | 'high' | 'full'

/** The percents from which a meter is `high` and `full`. */
export interface MeterLevels {
  high: number
  full: number
}

/** The context window's levels: compacting the conversation comes nearer from 70 percent. */
export const CONTEXT_LEVELS: MeterLevels = { high: 70, full: 90 }

/** The memory's levels, higher: a Mac keeps most of its memory in use as a matter of course. */
export const MEMORY_LEVELS: MeterLevels = { high: 90, full: 95 }

/** How full a meter at `percent` is, by its `levels`. */
export function meterLevel(percent: number, levels: MeterLevels): MeterLevel {
  if (percent >= levels.full) return 'full'
  if (percent >= levels.high) return 'high'
  return 'normal'
}
