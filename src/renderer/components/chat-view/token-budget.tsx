// Adapted from devl.dev's Token Budget component (MIT) for Hoot's Cells context view.
import { ArrowShrinkIcon } from '@hugeicons/core-free-icons'
import { motion, useReducedMotion } from 'motion/react'
import { useState } from 'react'
import type { ChatViewLimit, ChatViewUsagePart } from '../../../shared/chat-view'
import { currentLanguage } from '../../../shared/i18n/messages'
import { CONTEXT_LEVELS, meterLevel, type MeterLevel } from '../../lib/info-bar'
import { useMessages } from '../../lib/messages'
import { formatPercent } from '../../lib/usage'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Spinner } from '../ui/spinner'
import { KEEPS_KEYBOARD } from './message-dock'

/** A cell category in the context budget grid. */
export type BudgetPart = ChatViewUsagePart['kind'] | 'used' | 'free'

/** A non-free slice of tokens placed into the context grid. */
export interface BudgetSegment {
  part: Exclude<BudgetPart, 'free'>
  tokens: number
}

/** Number of cells and columns in the context budget grid (10 rows of 20). */
export const CONTEXT_CELLS = 200
export const CONTEXT_COLUMNS = 20

const PART_ORDER: readonly ChatViewUsagePart['kind'][] = [
  'system',
  'tools',
  'memory',
  'skills',
  'messages',
]

const PARTS: Record<BudgetPart, { cell: string; dot: string }> = {
  system: {
    cell: 'bg-stone-500 dark:bg-stone-400',
    dot: 'bg-stone-500 dark:bg-stone-400',
  },
  tools: {
    cell: 'bg-sky-500 dark:bg-sky-400',
    dot: 'bg-sky-500 dark:bg-sky-400',
  },
  memory: {
    cell: 'bg-emerald-500 dark:bg-emerald-400',
    dot: 'bg-emerald-500 dark:bg-emerald-400',
  },
  skills: {
    cell: 'bg-amber-500 dark:bg-amber-400',
    dot: 'bg-amber-500 dark:bg-amber-400',
  },
  messages: {
    cell: 'bg-violet-500 dark:bg-violet-400',
    dot: 'bg-violet-500 dark:bg-violet-400',
  },
  used: {
    cell: 'bg-violet-500 dark:bg-violet-400',
    dot: 'bg-violet-500 dark:bg-violet-400',
  },
  free: {
    cell: 'bg-foreground/[0.07]',
    dot: 'bg-foreground/15',
  },
}

const TONE_TEXT: Record<MeterLevel, string> = {
  normal: 'text-foreground',
  high: 'text-amber-700 dark:text-amber-400',
  full: 'text-red-700 dark:text-red-400',
}

const BAR_BG: Record<MeterLevel, string> = {
  normal: 'bg-foreground/55',
  high: 'bg-amber-500',
  full: 'bg-destructive',
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

/** Formats a token count for the context budget card: `0`, `650`, `4.2k`, `159k`, `1M`, `1.2M`. */
export function formatBudgetTokens(tokens: number): string {
  const value = Math.max(0, Math.round(tokens))
  if (value >= 999_500) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(value >= 100_000 ? 0 : 1).replace(/\.0$/, '')}k`
  }
  return String(value)
}

/** Maps context segments onto a fixed grid of cells using midpoint sampling. */
export function allocateContextCells(
  segments: readonly BudgetSegment[],
  capacity: number,
  fallbackPercent: number,
  cells = CONTEXT_CELLS,
): BudgetPart[] {
  const owners: BudgetPart[] = []
  if (segments.length > 0 && capacity > 0) {
    const perCell = capacity / cells
    let segIndex = 0
    let end = segments[0]!.tokens
    for (let i = 0; i < cells; i++) {
      const mid = (i + 0.5) * perCell
      while (segIndex < segments.length && mid > end) {
        segIndex++
        end += segments[segIndex]?.tokens ?? 0
      }
      owners.push(segIndex < segments.length ? segments[segIndex]!.part : 'free')
    }
    return owners
  }
  const share = Math.max(0, Math.min(1, fallbackPercent / 100))
  const filled = Math.round(share * cells)
  for (let i = 0; i < cells; i++) {
    owners.push(i < filled ? 'used' : 'free')
  }
  return owners
}

/** Rolling tabular-numeral text whose digits animate with spring physics. */
function Roll({ text, className }: { text: string; className?: string }) {
  const reduce = Boolean(useReducedMotion())
  let d = 0
  let o = 0
  const glyphs = [...text]
    .toReversed()
    .map((c) => {
      const digit = c >= '0' && c <= '9'
      return { c, digit, key: digit ? `d${d++}` : `s${o++}` }
    })
    .toReversed()

  return (
    <span className={cn('inline-flex whitespace-nowrap tabular-nums leading-none', className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex [--row:1.2em]">
        {glyphs.map(({ c, digit, key }) =>
          digit ? (
            <span className="relative inline-block h-(--row) overflow-hidden" key={key}>
              <span className="invisible block leading-(--row)">0</span>
              <motion.span
                animate={{ y: `${-Number(c) * 10}%` }}
                className="absolute inset-x-0 top-0 flex flex-col items-center"
                initial={false}
                transition={
                  reduce ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 30 }
                }
              >
                {DIGITS.map((n) => (
                  <span className="block h-(--row) leading-(--row)" key={n}>
                    {n}
                  </span>
                ))}
              </motion.span>
            </span>
          ) : (
            <span className="inline-block h-(--row) leading-(--row)" key={key}>
              {c === ' ' ? '\u00a0' : c}
            </span>
          ),
        )}
      </span>
    </span>
  )
}

function Bar({ percent, level }: { percent: number; level: MeterLevel }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-foreground/8">
      <div
        className={cn('h-full rounded-full', BAR_BG[level])}
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </div>
  )
}

function formatReset(resets: number | null): string {
  if (resets === null) return ''
  const diff = resets - Date.now()
  const locale = currentLanguage()
  if (diff < 24 * 60 * 60 * 1_000) {
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(resets)
  }
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(resets)
}

function formatCost(usd: number): string {
  return `$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)}`
}

function formatLimitName(
  limit: ChatViewLimit,
  chatView: ReturnType<typeof useMessages>['chatView'],
): string {
  if (limit.minutes === null) return chatView.spendLimit
  if (limit.minutes >= 1_440) return chatView.limitDays(Math.round(limit.minutes / 1_440))
  return chatView.limitHours(Math.max(1, Math.round(limit.minutes / 60)))
}

interface LegendEntry {
  part: BudgetPart
  label: string
  amount: string | null
  percent: number | null
}

export interface TokenBudgetProps {
  /** Model label shown in the subtitle when known. */
  model: string | null
  /** Known context window limit in tokens, or `null` when unknown. */
  limit: number | null
  /** Context tokens used as reported by the agent. */
  tokens: number
  /** Context fill percentage (`0` to `100`). */
  percent: number
  /** Breakdown parts when reported by the agent. */
  parts: readonly ChatViewUsagePart[]
  /** Account rate limits when reported by the agent. */
  limits?: readonly ChatViewLimit[]
  /** Session cost in USD when reported by the agent. */
  cost?: number | null
  /** Whether the session is currently compacting. */
  compacting?: boolean
  /** Triggers compaction; omit on the new-session page to hide the compact footer. */
  onCompact?: () => void
  /** Total number of cells in the grid. */
  cells?: number
  /** Number of columns in the cell grid. */
  columns?: number
  className?: string
}

/** Cells-based context window budget card powered by `motion/react`. */
export function TokenBudget({
  model,
  limit,
  tokens,
  percent: rawPercent,
  parts,
  limits = [],
  cost = null,
  compacting = false,
  onCompact,
  cells = CONTEXT_CELLS,
  columns = CONTEXT_COLUMNS,
  className,
}: TokenBudgetProps) {
  const { chatView } = useMessages()
  const reduce = Boolean(useReducedMotion())
  const [hover, setHover] = useState<BudgetPart | null>(null)

  const partMap = new Map<ChatViewUsagePart['kind'], number>()
  for (const part of parts) {
    if (part.tokens > 0) partMap.set(part.kind, (partMap.get(part.kind) ?? 0) + part.tokens)
  }
  const orderedParts: BudgetSegment[] = PART_ORDER.flatMap((kind) => {
    const count = partMap.get(kind) ?? 0
    return count > 0 ? [{ part: kind, tokens: count }] : []
  })
  const partsTotal = orderedParts.reduce((sum, item) => sum + item.tokens, 0)

  const knownLimit = limit !== null && limit > 0 ? limit : null
  const used = orderedParts.length > 0 ? partsTotal : tokens
  const percent =
    knownLimit !== null
      ? Math.min(100, Math.max(0, (used / knownLimit) * 100))
      : Math.min(100, Math.max(0, rawPercent))
  const level = meterLevel(percent, CONTEXT_LEVELS)

  const cellCapacity =
    knownLimit !== null
      ? Math.max(knownLimit, used)
      : used > 0 && percent > 0
        ? Math.max(used, used / (percent / 100))
        : 0
  const segments: BudgetSegment[] =
    orderedParts.length > 0 ? orderedParts : used > 0 ? [{ part: 'used', tokens: used }] : []
  const owners = allocateContextCells(segments, cellCapacity, percent, cells)
  const freeTokens = knownLimit !== null ? Math.max(knownLimit - used, 0) : null
  const freePercent = Math.max(0, 100 - percent)

  const windowLabel =
    knownLimit !== null ? chatView.contextBudget.window(formatBudgetTokens(knownLimit)) : null
  const subtitleParts: string[] = []
  if (model !== null && model !== '') subtitleParts.push(model)
  if (windowLabel !== null && (model === null || !/\b(context|window)\b/i.test(model))) {
    subtitleParts.push(windowLabel)
  }
  const subtitle = subtitleParts.length > 0 ? subtitleParts.join(' · ') : null

  const legend: LegendEntry[] = []
  for (const seg of segments) {
    const segPercent =
      cellCapacity > 0 ? (seg.tokens / cellCapacity) * 100 : seg.part === 'used' ? percent : null
    legend.push({
      part: seg.part,
      label: chatView.usageParts[seg.part],
      amount: formatBudgetTokens(seg.tokens),
      percent: segPercent,
    })
  }
  if (freeTokens !== null) {
    legend.push({
      part: 'free',
      label: chatView.usageParts.free,
      amount: formatBudgetTokens(freeTokens),
      percent: knownLimit !== null ? (freeTokens / knownLimit) * 100 : freePercent,
    })
  } else if (used > 0) {
    legend.push({
      part: 'free',
      label: chatView.usageParts.free,
      amount: formatPercent(freePercent),
      percent: null,
    })
  }

  const focus: LegendEntry | null =
    hover === null
      ? null
      : (legend.find((entry) => entry.part === hover) ?? {
          part: hover,
          label: chatView.usageParts[hover],
          amount: hover === 'free' ? formatPercent(freePercent) : formatPercent(percent),
          percent: null,
        })

  const tone = TONE_TEXT[level]
  const footerText = compacting
    ? chatView.now.compacting
    : freeTokens !== null
      ? freeTokens > 0
        ? chatView.contextBudget.remaining(formatBudgetTokens(freeTokens))
        : chatView.contextBudget.windowFull
      : used > 0
        ? chatView.contextBudget.compactHint
        : chatView.contextBudget.empty

  const gridLabel =
    knownLimit !== null
      ? chatView.contextBudget.ariaLabel(formatBudgetTokens(used), formatBudgetTokens(knownLimit))
      : `${formatBudgetTokens(used)} ${chatView.contextBudget.tokens}`

  return (
    <div className={cn('flex w-full flex-col gap-3.5 text-card-foreground', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-medium">{chatView.contextBudget.title}</span>
          {subtitle !== null && (
            <span
              className="truncate font-mono text-xs text-muted-foreground"
              data-testid="chat-context-subtitle"
            >
              {subtitle}
            </span>
          )}
        </div>
        {cost !== null && cost > 0 && (
          <span
            className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
            title={chatView.cost}
            data-testid="chat-usage-cost"
          >
            {formatCost(cost)}
          </span>
        )}
      </div>

      <div className="flex h-7 items-baseline justify-between gap-2.5">
        <span className="flex shrink-0 items-baseline gap-1.5 text-sm whitespace-nowrap">
          <Roll
            className={cn('text-xl font-medium tracking-tight', tone)}
            text={formatBudgetTokens(used)}
          />
          <span className="text-xs text-muted-foreground">
            {knownLimit !== null
              ? chatView.contextBudget.ofTokens(formatBudgetTokens(knownLimit))
              : chatView.contextBudget.tokens}
          </span>
        </span>
        {focus !== null ? (
          <span
            className="flex min-w-0 items-center gap-1.5 text-xs leading-none"
            role="status"
            data-testid="chat-context-focus"
          >
            <span
              className={cn(
                'size-2 shrink-0 rounded-[calc(var(--radius)*0.2)]',
                PARTS[focus.part].dot,
              )}
            />
            <span className="min-w-0 truncate font-medium">{focus.label}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {focus.amount}
              {focus.percent !== null && ` · ${formatPercent(focus.percent)}`}
            </span>
          </span>
        ) : (
          <Roll
            className={cn('shrink-0 text-xs', level === 'normal' ? 'text-muted-foreground' : tone)}
            text={chatView.contextBudget.full(formatPercent(percent))}
          />
        )}
      </div>

      <div
        className="grid gap-[2.5px]"
        role="img"
        aria-label={gridLabel}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        onPointerLeave={() => setHover(null)}
        data-testid="chat-context-cells"
      >
        {owners.map((part, i) => {
          const row = Math.floor(i / columns)
          const col = i % columns
          const squeeze = compacting && (part === 'messages' || part === 'used')
          const on = hover === null || hover === part
          return (
            <motion.div
              animate={
                squeeze ? { scaleX: 0.35, opacity: 0.55 } : { scaleX: 1, opacity: on ? 1 : 0.18 }
              }
              className={cn('aspect-square rounded-[calc(var(--radius)*0.25)]', PARTS[part].cell)}
              data-active={on ? 'true' : 'false'}
              data-part={part}
              data-squeeze={squeeze ? 'true' : undefined}
              initial={false}
              key={i}
              onPointerEnter={() => setHover(part)}
              style={{
                transition: reduce ? undefined : `background-color 320ms ease ${(row + col) * 8}ms`,
              }}
              transition={
                squeeze
                  ? { duration: 0.5, delay: (col % columns) * 0.015, ease: [0.23, 1, 0.32, 1] }
                  : reduce
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 420, damping: 30 }
              }
            />
          )
        })}
      </div>

      {legend.length > 0 && (
        <ul className="flex flex-wrap gap-1" data-testid="chat-context-legend">
          {legend.map((entry) => (
            <li key={entry.part}>
              <button
                type="button"
                className={cn(
                  'flex h-6.5 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-xs outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                  hover === entry.part && 'bg-accent',
                )}
                onBlur={() => setHover(null)}
                onFocus={() => setHover(entry.part)}
                onPointerEnter={() => setHover(entry.part)}
                onPointerLeave={() => setHover(null)}
                {...KEEPS_KEYBOARD}
              >
                <span
                  className={cn('size-2 rounded-[calc(var(--radius)*0.2)]', PARTS[entry.part].dot)}
                />
                <span className="text-muted-foreground">{entry.label}</span>
                {entry.amount !== null && <Roll className="font-medium" text={entry.amount} />}
              </button>
            </li>
          ))}
        </ul>
      )}

      {limits.length > 0 && (
        <div className="flex flex-col gap-2 border-t pt-3 text-xs" data-testid="chat-usage-limits">
          {limits.map((item, index) => (
            <div
              key={`${item.minutes ?? 'spend'}-${index}`}
              className="grid grid-cols-[3.25rem_1fr_2.5rem_2.75rem] items-center gap-2 tabular-nums"
            >
              <span className="text-muted-foreground">{formatLimitName(item, chatView)}</span>
              <Bar percent={item.percent} level={meterLevel(item.percent, CONTEXT_LEVELS)} />
              <span className="text-right font-medium">{formatPercent(item.percent)}</span>
              <span className="text-right font-mono text-muted-foreground">
                {formatReset(item.resets)}
              </span>
            </div>
          ))}
        </div>
      )}

      {onCompact !== undefined && (
        <div className="flex items-center justify-between gap-3 border-t pt-3">
          <span aria-live="polite" className="min-w-0 text-xs text-pretty text-muted-foreground">
            {footerText}
          </span>
          <Button
            className="shrink-0"
            disabled={compacting}
            onClick={onCompact}
            size="sm"
            variant="outline"
            data-testid="chat-compact"
            {...KEEPS_KEYBOARD}
          >
            {compacting ? (
              <Spinner className="size-3.5" />
            ) : (
              <Icon icon={ArrowShrinkIcon} className="size-3.5" />
            )}
            {chatView.compact}
          </Button>
        </div>
      )}
    </div>
  )
}
