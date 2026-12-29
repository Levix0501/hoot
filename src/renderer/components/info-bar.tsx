import { useEffect, useState } from 'react'
import type { InfoBarReport } from '../../shared/info-bar'
import type { ToolId } from '../../shared/tools'
import type { SystemMemory } from '../../shared/usage'
import { api } from '../lib/api'
import {
  CONTEXT_LEVELS,
  formatTokens,
  infoBarContents,
  MEMORY_LEVELS,
  meterLevel,
  type InfoBarContents,
  type MeterLevel,
  type MeterLevels,
} from '../lib/info-bar'
import { useMessages } from '../lib/messages'
import { formatGigabytes, formatPercent } from '../lib/usage'
import { hasChat, showChat, showsChat, useChatViews } from '../store/chat-view-store'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

/** How often the bar reads its session's report again. */
const REPORT_INTERVAL_MS = 500
/** How often the bar looks at the computer's memory again. */
const MEMORY_INTERVAL_MS = 2_000

/**
 * Gives `got` what `read` gives, again and again while the window shows: at
 * once, as it shows again, and `interval` milliseconds after each read.
 * Returns what stops it.
 */
function poll<T>(read: () => Promise<T>, interval: number, got: (value: T) => void): () => void {
  let stopped = false
  let busy = false
  let timer: number | undefined
  const look = async () => {
    window.clearTimeout(timer)
    if (stopped || busy || document.visibilityState === 'hidden') return
    busy = true
    try {
      const value = await read()
      if (!stopped) got(value)
    } catch {
      // The next look tries again.
    } finally {
      busy = false
    }
    if (!stopped) timer = window.setTimeout(() => void look(), interval)
  }
  const shown = () => {
    if (document.visibilityState === 'visible') void look()
  }
  void look()
  document.addEventListener('visibilitychange', shown)
  return () => {
    stopped = true
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', shown)
  }
}

/**
 * What the plugin of a session last reported; `null` before it reported
 * anything. A read that finds none once one was found, as of the file while
 * the plugin writes it, keeps the report found last.
 */
function useInfoBarReport(sessionId: string): InfoBarReport | null {
  const [report, setReport] = useState<InfoBarReport | null>(null)
  useEffect(
    () =>
      poll(
        () => api.getInfoBarReport(sessionId),
        REPORT_INTERVAL_MS,
        (found) => {
          if (found !== null) setReport(found)
        },
      ),
    [sessionId],
  )
  return report
}

/** The computer's memory; `null` before Hoot looked. */
function useSystemMemory(): SystemMemory | null {
  const [memory, setMemory] = useState<SystemMemory | null>(null)
  useEffect(() => poll(() => api.getSystemMemory(), MEMORY_INTERVAL_MS, setMemory), [])
  return memory
}

/** The color of a ring's arc at each level. */
const ARC_COLORS: Record<MeterLevel, string> = {
  normal: 'stroke-foreground/45',
  high: 'stroke-amber-500',
  full: 'stroke-destructive',
}

/** A ring's radius and the width of its line, in a box 16 wide. */
const RING_RADIUS = 5.5
const RING_WIDTH = 2.5
const RING_LENGTH = 2 * Math.PI * RING_RADIUS

/** How full something is, as a ring whose arc runs clockwise from the top. */
function Ring({ percent, levels }: { percent: number; levels: MeterLevels }) {
  const share = Math.max(0, Math.min(100, percent)) / 100
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 -rotate-90" aria-hidden>
      <circle
        cx="8"
        cy="8"
        r={RING_RADIUS}
        fill="none"
        strokeWidth={RING_WIDTH}
        className="stroke-foreground/12"
      />
      {share > 0 && (
        <circle
          cx="8"
          cy="8"
          r={RING_RADIUS}
          fill="none"
          strokeWidth={RING_WIDTH}
          strokeLinecap="round"
          strokeDasharray={`${RING_LENGTH * share} ${RING_LENGTH}`}
          className={ARC_COLORS[meterLevel(percent, levels)]}
        />
      )}
    </svg>
  )
}

/** How full something is, which its tooltip names: a ring, the percent, and what it comes to. */
function Meter({
  name,
  percent,
  amount,
  levels,
  ...props
}: {
  name: string
  percent: number
  amount: string
  levels: MeterLevels
} & React.ComponentProps<'span'>) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex shrink-0 items-center gap-1.5" {...props} />}>
        <Ring percent={percent} levels={levels} />
        <span className="tabular-nums">
          <span className="text-foreground/75">{formatPercent(percent)}</span> ({amount})
        </span>
      </TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  )
}

/** The model and effort level, how full the context window is, and the memory in use. */
function Contents({ contents }: { contents: InfoBarContents }) {
  const t = useMessages()
  const { model, effort, context, memory } = contents
  return (
    <>
      <span className="flex shrink-0 items-center gap-1.5" data-testid="info-bar-model">
        <span className="text-foreground/80">{model}</span>
        {effort !== null && (
          <>
            <span className="text-muted-foreground/50">·</span>
            <span>{effort}</span>
          </>
        )}
      </span>
      <Meter
        name={t.sessions.context}
        percent={context.percent}
        amount={formatTokens(context.tokens)}
        levels={CONTEXT_LEVELS}
        data-testid="info-bar-context"
      />
      <Meter
        name={t.sessions.memory}
        percent={memory.percent}
        amount={formatGigabytes(memory.used)}
        levels={MEMORY_LEVELS}
        data-testid="info-bar-memory"
      />
    </>
  )
}

/**
 * What a Claude Code session's bar shows, as the plugin Hoot gives Claude
 * Code reports it (see `InfoBarReport`), with how much of the computer's
 * memory is in use: all of it at once, once all of it is known (see
 * `infoBarContents`).
 */
function Report({ sessionId }: { sessionId: string }) {
  const contents = infoBarContents(useInfoBarReport(sessionId), useSystemMemory())
  return contents !== null && <Contents contents={contents} />
}

/** What shows a session as its terminal or as a chat; nothing for one that has no chat. */
function ViewSwitch({ sessionId }: { sessionId: string }) {
  const t = useMessages()
  const available = useChatViews((state) => hasChat(state, sessionId))
  const chat = useChatViews((state) => showsChat(state, sessionId))
  if (!available) return null
  return (
    <Tabs
      className="shrink-0"
      value={chat ? 'chat' : 'terminal'}
      onValueChange={(value) => showChat(sessionId, value === 'chat')}
      data-testid="view-switch"
    >
      <TabsList className="h-7! rounded-md p-0.5">
        <TabsTrigger value="terminal" className="rounded-sm px-2 text-xs">
          {t.sessions.terminal}
        </TabsTrigger>
        <TabsTrigger value="chat" className="rounded-sm px-2 text-xs">
          {t.chatView.chat}
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
}

/**
 * The bar under a session's terminal, or its chat: for Claude Code the model
 * the session runs and its effort level, how full its context window is, and
 * the memory in use (see `Report`), lined up with the terminal's text; at
 * the bar's end what switches between the two (see `ViewSwitch`). It is as
 * high as the sidebar's footer, so that at the window's bottom it lines up
 * with Settings. Shown for one session only: a bar for another session is
 * another bar, keyed by it.
 */
export function InfoBar({ sessionId, toolId }: { sessionId: string; toolId: ToolId }) {
  return (
    <div
      className="flex h-11.5 shrink-0 items-center gap-4 bg-background pr-2 pl-3.5 text-[0.8125rem] text-muted-foreground"
      data-testid="info-bar"
    >
      {/* One line high: what has no room on it goes to the next, out of sight, so none is cut. */}
      <div className="flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-4 overflow-hidden">
        {toolId === 'claude' && <Report sessionId={sessionId} />}
      </div>
      <ViewSwitch sessionId={sessionId} />
    </div>
  )
}
