import { cn } from 'cn'
import { ListChecksIcon, MemoryStickIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { InfoBarReport } from '../../shared/info-bar'
import { api } from '../lib/api'
import { contextFill, modelName, shownActivity, type ShownActivity } from '../lib/info-bar'
import { formatMemory } from '../lib/usage'
import { Spinner } from './ui/spinner'

/** How often the bar reads its session's report again. */
const REPORT_INTERVAL_MS = 500
/**
 * How often the bar looks at the memory its session holds again, and how
 * soon while it has not found the session yet, as just after it started.
 */
const MEMORY_INTERVAL_MS = 5_000
const MEMORY_FIRST_INTERVAL_MS = 1_000

/**
 * Gives `got` what `read` gives, again and again while the window shows: at
 * once, as it shows again, and as many milliseconds after each read as
 * `interval` says for what it read. Returns what stops it.
 */
function poll<T>(
  read: () => Promise<T>,
  interval: (value: T | undefined) => number,
  got: (value: T) => void,
): () => void {
  let stopped = false
  let busy = false
  let timer: number | undefined
  const look = async () => {
    window.clearTimeout(timer)
    if (stopped || busy || document.visibilityState === 'hidden') return
    busy = true
    let value: T | undefined
    try {
      value = await read()
      if (!stopped) got(value)
    } catch {
      // The next look tries again.
    } finally {
      busy = false
    }
    if (!stopped) timer = window.setTimeout(() => void look(), interval(value))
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

/** What the plugin of a session reported, as Hoot last read it, and when that was. */
interface Reading {
  /** `null` before the plugin reported anything. */
  report: InfoBarReport | null
  /** In milliseconds since the Unix epoch. */
  at: number
}

/** What the plugin of a session last reported; `null` before Hoot read it. */
function useInfoBarReport(sessionId: string): Reading | null {
  const [reading, setReading] = useState<Reading | null>(null)
  useEffect(
    () =>
      poll(
        async () => ({ report: await api.getInfoBarReport(sessionId), at: Date.now() }),
        () => REPORT_INTERVAL_MS,
        setReading,
      ),
    [sessionId],
  )
  return reading
}

/** The memory a session holds, in bytes; `null` before Hoot looked, and where it cannot look. */
function useSessionMemory(sessionId: string): number | null {
  const [memory, setMemory] = useState<number | null>(null)
  useEffect(
    () =>
      poll(
        async () => (await api.getUsage())?.sessions[sessionId]?.memory ?? null,
        (found) =>
          found === undefined || found === null ? MEMORY_FIRST_INTERVAL_MS : MEMORY_INTERVAL_MS,
        setMemory,
      ),
    [sessionId],
  )
  return memory
}

function Chip({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      className={cn('inline-flex h-5 items-center gap-1.5 rounded-md bg-muted px-1.5', className)}
      {...props}
    />
  )
}

function ContextMeter({ percent }: { percent: number }) {
  return (
    <>
      <span className="block h-1 w-12 overflow-hidden rounded-full bg-foreground/10">
        <span
          className={cn(
            'block h-full rounded-full transition-[width] duration-300',
            contextFill(percent),
          )}
          style={{ width: `${Math.max(2, Math.min(100, percent))}%` }}
        />
      </span>
      <span className="tabular-nums">{Math.round(percent)}%</span>
    </>
  )
}

function Activity({ activity }: { activity: NonNullable<ShownActivity> }) {
  if (activity.kind === 'tool') {
    return (
      <>
        <Spinner className="size-3 text-current/70" />
        <span className="shrink-0 text-foreground/80">{activity.tool.name}</span>
        {activity.tool.target !== '' && <span className="truncate">{activity.tool.target}</span>}
      </>
    )
  }
  const { text, done, total } = activity.todos
  return (
    <>
      <ListChecksIcon className="size-3.5 shrink-0" />
      {text !== null && <span className="truncate text-foreground/80">{text}</span>}
      <span className="shrink-0 tabular-nums">
        {done}/{total}
      </span>
    </>
  )
}

/** The chips of a report: the model and effort level, and how full the context window is. */
function ReportChips({ report }: { report: InfoBarReport }) {
  const model = modelName(report)
  return (
    <>
      {model !== null && (
        <Chip className="shrink-0" data-testid="info-bar-model">
          <span className="text-foreground/80">{model}</span>
          {report.effort !== null && (
            <>
              <span className="text-muted-foreground/60">·</span>
              <span>{report.effort}</span>
            </>
          )}
        </Chip>
      )}
      <Chip className="shrink-0">
        <ContextMeter percent={report.context ?? 0} />
      </Chip>
    </>
  )
}

/**
 * The bar under a Claude Code session's terminal: the model the session runs
 * and its effort level, how full its context window is, the memory it holds,
 * and what its agent does, the tool it runs or how far its todo list is. All
 * but the memory as the plugin Hoot gives Claude Code reports it (see
 * `InfoBarReport`). The Issues window's button floats over the bar's right
 * end, so the bar keeps clear of it, with what varies most last. Shown for
 * one session only: a bar for another session is another bar, keyed by it.
 */
export function InfoBar({ sessionId }: { sessionId: string }) {
  const reading = useInfoBarReport(sessionId)
  const memory = useSessionMemory(sessionId)
  const report = reading?.report ?? null
  const activity = report === null ? null : shownActivity(report, reading?.at ?? 0)
  return (
    <div
      className="flex h-8 shrink-0 items-center gap-1.5 bg-background pr-28 pl-3 text-xs text-muted-foreground"
      data-testid="info-bar"
    >
      {report !== null && <ReportChips report={report} />}
      {memory !== null && (
        <Chip className="shrink-0 gap-1 tabular-nums">
          <MemoryStickIcon className="size-3.5" />
          {formatMemory(memory)}
        </Chip>
      )}
      {activity !== null && (
        <Chip className="min-w-0" data-testid="info-bar-activity">
          <Activity activity={activity} />
        </Chip>
      )}
    </div>
  )
}
