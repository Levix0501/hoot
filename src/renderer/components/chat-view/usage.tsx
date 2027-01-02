import { useEffect, useState } from 'react'
import type { ChatViewUsage } from '../../../shared/chat-view'
import { api } from '../../lib/api'
import {
  claudeModelName,
  CONTEXT_LEVELS,
  formatTokens,
  meterLevel,
  modelName,
  type MeterLevel,
} from '../../lib/info-bar'
import { useMessages } from '../../lib/messages'
import { formatPercent } from '../../lib/usage'
import { cn } from '../../lib/utils'
import { useAppStore, type UiSession } from '../../store/app-store'
import { useChatViews } from '../../store/chat-view-store'
import { Popover, PopoverTrigger } from '../ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { useInfoBarReport } from '../use-usage'
import { CONTROL, KEEPS_KEYBOARD, OverBox, useOverBox } from './message-dock'
import { TokenBudget } from './token-budget'

/** How full the context window is: in percent, and how much that is of how much, where known. */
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

function amountOf({ amount, of }: Fill): string {
  return of === null ? amount : `${amount} / ${of}`
}

/** What the context meter shows, in words (for the tooltip). */
function TooltipRow({ name, fill, className }: { name: string; fill: Fill; className?: string }) {
  return (
    <span className={cn('flex items-baseline justify-between gap-4 tabular-nums', className)}>
      {name}
      <span className="text-muted-foreground">{amountOf(fill)}</span>
    </span>
  )
}

/**
 * How full the session's context window is: a click opens the cells-based
 * `TokenBudget` card with interactive category breakdown, compact button,
 * rate limits and cost. Pass `session = null` on the new-session page for 0%.
 */
export function Usage({ session, model }: { session: UiSession | null; model?: string | null }) {
  const { sessions } = useMessages()
  const [open, setOpen] = useState(false)
  const [button, place] = useOverBox()
  const report = useInfoBarReport(session?.toolId === 'claude' ? session.id : null)
  const viewContext = useChatViews((state) =>
    session === null ? null : (state.views[session.id]?.content.context ?? null),
  )
  const compacting = useChatViews((state) =>
    session === null ? false : (state.views[session.id]?.content.compacting ?? false),
  )
  const reportedModelId = useChatViews((state) =>
    session === null ? null : (state.views[session.id]?.content.settings?.model?.id ?? null),
  )
  const savedModel = useAppStore((state) =>
    session === null || session.savedSessionId === null
      ? null
      : (state.savedSessions.find((each) => each.id === session.savedSessionId)?.model ?? null),
  )
  const [loaded, setLoaded] = useState<{
    sessionId: string
    snapshot: string
    usage: ChatViewUsage
  } | null>(null)

  const sessionId = session?.id ?? null
  const rawContext =
    session === null
      ? { percent: 0, tokens: 0, window: null }
      : session.toolId === 'claude'
        ? (report?.context ?? viewContext ?? { percent: 0, tokens: 0, window: null })
        : (viewContext ?? { percent: 0, tokens: 0, window: null })
  const snapshot = `${rawContext.tokens}:${compacting ? '1' : '0'}`

  useEffect(() => {
    if (!open || sessionId === null) return
    let live = true
    void api
      .getChatViewUsage(sessionId)
      .then((result) => {
        if (live && result !== null) setLoaded({ sessionId, snapshot, usage: result })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [open, sessionId, snapshot])

  const details = loaded !== null && loaded.sessionId === sessionId ? loaded.usage : null
  const knownLimit = rawContext.window !== null && rawContext.window > 0 ? rawContext.window : null

  const inWindow: Fill = {
    percent: rawContext.percent,
    amount: formatTokens(rawContext.tokens),
    of: knownLimit === null ? null : formatTokens(knownLimit),
    level: meterLevel(rawContext.percent, CONTEXT_LEVELS),
  }

  const resolvedModel =
    session === null
      ? (model ?? null)
      : session.toolId === 'claude'
        ? ((report === null ? null : modelName(report)) ??
          (reportedModelId !== null
            ? claudeModelName(reportedModelId)
            : savedModel !== null
              ? claudeModelName(savedModel)
              : null))
        : (reportedModelId ?? savedModel)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip disabled={open}>
        <TooltipTrigger
          render={
            <PopoverTrigger
              ref={button}
              className={CONTROL}
              aria-label={sessions.context}
              data-testid="chat-usage"
              {...KEEPS_KEYBOARD}
            />
          }
        >
          <span className="flex items-center gap-1.5" data-testid="chat-context">
            <Ring {...inWindow} />
            {formatPercent(inWindow.percent)}
          </span>
        </TooltipTrigger>
        <TooltipContent>
          <TooltipRow name={sessions.context} fill={inWindow} />
        </TooltipContent>
      </Tooltip>
      <OverBox
        place={place}
        className="w-88 overflow-y-auto p-3.5"
        initialFocus={false}
        data-testid="chat-usage-details"
      >
        <TokenBudget
          model={resolvedModel}
          limit={knownLimit}
          tokens={rawContext.tokens}
          percent={rawContext.percent}
          parts={details?.parts ?? []}
          limits={details?.limits ?? []}
          cost={details?.cost ?? null}
          compacting={compacting}
          onCompact={
            session === null
              ? undefined
              : () => {
                  void api.compactChatView(session.id)
                  setOpen(false)
                }
          }
        />
      </OverBox>
    </Popover>
  )
}
