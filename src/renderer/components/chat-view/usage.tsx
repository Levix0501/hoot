import { useEffect, useState, type ReactNode } from 'react'
import type { ChatViewLimit, ChatViewUsage } from '../../../shared/chat-view'
import { currentLanguage } from '../../../shared/i18n/messages'
import { api } from '../../lib/api'
import {
  CONTEXT_LEVELS,
  formatFewTokens,
  formatTokens,
  MEMORY_LEVELS,
  meterLevel,
  type MeterLevel,
} from '../../lib/info-bar'
import { useMessages } from '../../lib/messages'
import { formatGigabytes, formatPercent } from '../../lib/usage'
import { cn } from '../../lib/utils'
import type { UiSession } from '../../store/app-store'
import { useChatViews } from '../../store/chat-view-store'
import { Popover, PopoverTrigger } from '../ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { useInfoBarReport, useSystemMemory } from '../use-usage'
import { CONTROL, KEEPS_KEYBOARD, OverBox, useOverBox } from './message-dock'

/** How full something is: in percent, and how much that is of how much, where that is known. */
interface Fill {
  percent: number
  amount: string
  of: string | null
  level: MeterLevel
}

const STROKES: Record<MeterLevel, string> = {
  normal: 'stroke-foreground/55',
  high: 'stroke-amber-500',
  full: 'stroke-destructive',
}

const FILLS: Record<MeterLevel, string> = {
  normal: 'fill-foreground/55',
  high: 'fill-amber-500',
  full: 'fill-destructive',
}

const BAR_BG: Record<MeterLevel, string> = {
  normal: 'bg-foreground/55',
  high: 'bg-amber-500',
  full: 'bg-destructive',
}

/** Shades of grey for the parts of the context window, messages strongest. */
const SHADES = [
  'bg-foreground/70',
  'bg-foreground/48',
  'bg-foreground/34',
  'bg-foreground/24',
  'bg-foreground/16',
]

const METER = 'size-3.5 shrink-0'

/** How full the context window is: a ring whose arc runs clockwise from the top. */
function Ring({ percent, level }: Fill) {
  const circle = { cx: 7, cy: 7, r: 6, fill: 'none', strokeWidth: 2 }
  return (
    <svg viewBox="0 0 14 14" className={cn(METER, '-rotate-90')} aria-hidden>
      <circle {...circle} className="stroke-foreground/15" />
      {/* Its round end would be a dot at none. */}
      {percent > 0 && (
        <circle
          {...circle}
          pathLength={100}
          strokeLinecap="round"
          strokeDasharray={`${percent} 100`}
          className={STROKES[level]}
        />
      )}
    </svg>
  )
}

/** How much of the memory is in use: a chip that fills from below, so that it is not taken for the ring. */
function Chip({ percent, level }: Fill) {
  const height = (8 * percent) / 100
  return (
    <svg viewBox="0 0 14 14" className={METER} aria-hidden>
      <rect
        x="1.25"
        y="1.25"
        width="11.5"
        height="11.5"
        rx="3.25"
        fill="none"
        strokeWidth="1.5"
        className="stroke-foreground/25"
      />
      <rect x="3.5" y={11 - height} width="7" height={height} rx="1.25" className={FILLS[level]} />
    </svg>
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

function amountOf({ amount, of }: Fill): string {
  return of === null ? amount : `${amount} / ${of}`
}

/** What a meter shows, in words (for the tooltip). */
function TooltipRow({ name, fill, className }: { name: string; fill: Fill; className?: string }) {
  return (
    <span className={cn('flex items-baseline justify-between gap-4 tabular-nums', className)}>
      {name}
      <span className="text-muted-foreground">{amountOf(fill)}</span>
    </span>
  )
}

function DetailRow({ name, children }: { name: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-6 items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-muted-foreground">{name}</span>
      <span className="tabular-nums">{children}</span>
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

/**
 * How full the session's context window is, and the computer's memory: a click
 * opens the details card with context breakdown, compact button, rate limits,
 * memory and cost. Pass `session = null` on the new-session page for 0% context.
 */
export function Usage({ session }: { session: UiSession | null }) {
  const { chatView, sessions } = useMessages()
  const [open, setOpen] = useState(false)
  const [button, place] = useOverBox()
  const report = useInfoBarReport(session?.toolId === 'claude' ? session.id : null)
  const viewContext = useChatViews((state) =>
    session === null ? null : (state.views[session.id]?.content.context ?? null),
  )
  const compacting = useChatViews((state) =>
    session === null ? false : (state.views[session.id]?.content.compacting ?? false),
  )
  const memory = useSystemMemory()
  const [details, setDetails] = useState<ChatViewUsage | null>(null)

  const sessionId = session?.id ?? null
  useEffect(() => {
    if (!open || sessionId === null) return
    let live = true
    void api
      .getChatViewUsage(sessionId)
      .then((result) => {
        if (live) setDetails(result)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [open, sessionId])

  if (memory === null) return null

  const used = (memory.used / memory.total) * 100
  const inUse: Fill = {
    percent: used,
    amount: formatGigabytes(memory.used),
    of: formatGigabytes(memory.total, true),
    level: meterLevel(used, MEMORY_LEVELS),
  }

  const rawContext =
    session === null
      ? { percent: 0, tokens: 0, window: null }
      : session.toolId === 'claude'
        ? (report?.context ?? viewContext ?? { percent: 0, tokens: 0, window: null })
        : (viewContext ?? { percent: 0, tokens: 0, window: null })

  const inWindow: Fill = {
    percent: rawContext.percent,
    amount: formatTokens(rawContext.tokens),
    of: rawContext.window === null ? null : formatTokens(rawContext.window),
    level: meterLevel(rawContext.percent, CONTEXT_LEVELS),
  }

  const canCompact = session !== null && !compacting
  const parts = details?.parts ?? []
  const limits = details?.limits ?? []
  const cost = details?.cost ?? null
  const partsTotal = parts.reduce((sum, p) => sum + p.tokens, 0)
  const denom =
    rawContext.window ??
    (partsTotal > 0 ? partsTotal / Math.max(rawContext.percent / 100, 0.01) : 0)

  const tooltipWords = (
    <>
      <TooltipRow name={sessions.context} fill={inWindow} />
      <TooltipRow name={sessions.memory} fill={inUse} />
    </>
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip disabled={open}>
        <TooltipTrigger
          render={
            <PopoverTrigger
              ref={button}
              className={cn(CONTROL, 'gap-3')}
              aria-label={chatView.usage}
              data-testid="chat-usage"
              {...KEEPS_KEYBOARD}
            />
          }
        >
          <span className="flex items-center gap-1.5" data-testid="chat-context">
            <Ring {...inWindow} />
            {formatPercent(inWindow.percent)}
          </span>
          <span className="flex items-center gap-1.5" data-testid="chat-memory">
            <Chip {...inUse} />
            {formatPercent(inUse.percent)}
          </span>
        </TooltipTrigger>
        <TooltipContent>
          <span className="flex flex-col">{tooltipWords}</span>
        </TooltipContent>
      </Tooltip>
      <OverBox
        place={place}
        className="w-72 p-0 text-[0.8125rem]"
        initialFocus={false}
        data-testid="chat-usage-details"
      >
        <div className="p-3.5 pb-2.5">
          <div className="flex h-6 items-center gap-2">
            {sessions.context}
            <span className="flex-1 text-muted-foreground tabular-nums">{amountOf(inWindow)}</span>
            {canCompact && (
              <button
                type="button"
                className="h-6 shrink-0 cursor-pointer rounded-md bg-foreground/6 px-2 text-xs text-foreground outline-none hover:bg-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50"
                onClick={() => {
                  void api.compactChatView(session.id)
                  setOpen(false)
                }}
                data-testid="chat-compact"
                {...KEEPS_KEYBOARD}
              >
                {chatView.compact}
              </button>
            )}
          </div>
          {parts.length > 0 && denom > 0 ? (
            <div className="my-2.5 flex h-1.5 gap-px overflow-hidden rounded-full bg-foreground/8">
              {parts.map(({ kind, tokens }, index) => (
                <span
                  key={kind}
                  className={cn('h-full', SHADES[index % SHADES.length])}
                  style={{ width: `${Math.min(100, (tokens / denom) * 100)}%` }}
                />
              ))}
            </div>
          ) : (
            <div className="my-2.5">
              <Bar percent={inWindow.percent} level={inWindow.level} />
            </div>
          )}
          {parts.map(({ kind, tokens }, index) => (
            <DetailRow
              key={kind}
              name={
                <>
                  <span className={cn('size-2 rounded-[3px]', SHADES[index % SHADES.length])} />
                  {chatView.usageParts[kind]}
                </>
              }
            >
              {tokens < 1_000 ? formatFewTokens(tokens) : formatTokens(tokens)}
            </DetailRow>
          ))}
        </div>
        {limits.length > 0 && (
          <>
            <div className="h-px bg-border" />
            <div className="flex flex-col gap-2 px-3.5 py-3">
              {limits.map((limit, index) => (
                <div
                  key={`${limit.minutes ?? 'spend'}-${index}`}
                  className="grid grid-cols-[3.25rem_1fr_2.5rem_2.75rem] items-center tabular-nums"
                >
                  <span className="text-muted-foreground">{formatLimitName(limit, chatView)}</span>
                  <Bar percent={limit.percent} level={meterLevel(limit.percent, CONTEXT_LEVELS)} />
                  <span className="text-right">{formatPercent(limit.percent)}</span>
                  <span className="text-right text-muted-foreground">
                    {formatReset(limit.resets)}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="h-px bg-border" />
        <div className="px-3.5 py-2">
          <DetailRow name={sessions.memory}>{amountOf(inUse)}</DetailRow>
          {cost !== null && cost > 0 && (
            <DetailRow name={chatView.cost}>{formatCost(cost)}</DetailRow>
          )}
        </div>
      </OverBox>
    </Popover>
  )
}
