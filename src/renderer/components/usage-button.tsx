import { cn } from 'cn'
import { AppWindowIcon, AppWindowMacIcon, MemoryStickIcon } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { ProcessUsage, UsageSample } from '../../shared/usage'
import { api } from '../lib/api'
import { sessionState } from '../lib/session-state'
import { formatCpu, formatMemory, formatSystemMemory, totalMemory, usageGroups } from '../lib/usage'
import { shownSessionName, useAppStore } from '../store/app-store'
import { StateLight } from './state-light'
import { ToolIcon } from './tool-icon'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { Separator } from './ui/separator'

/** How often the readout looks again while its list is open, and while it is not. */
const OPEN_INTERVAL_MS = 2_000
const CLOSED_INTERVAL_MS = 5_000

/**
 * What Hoot and its sessions use, looked at again and again while `active`
 * and the window shows, more often while the list is `open`, and at once as
 * either begins; `null` before the first look, and where Hoot cannot look.
 */
function useUsageSample(active: boolean, open: boolean): UsageSample | null {
  const [sample, setSample] = useState<UsageSample | null>(null)
  useEffect(() => {
    if (!active) return
    let stopped = false
    let busy = false
    let timer: number | undefined
    const look = async () => {
      window.clearTimeout(timer)
      if (stopped || busy || document.visibilityState === 'hidden') return
      busy = true
      try {
        const next = await api.getUsage()
        if (!stopped) setSample(next)
      } catch {
        // The next look tries again.
      } finally {
        busy = false
      }
      if (stopped) return
      timer = window.setTimeout(() => void look(), open ? OPEN_INTERVAL_MS : CLOSED_INTERVAL_MS)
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
  }, [active, open])
  return sample
}

/** A thin bar, filled to `value` percent. */
function Bar({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn('block h-1 overflow-hidden rounded-full bg-foreground/10', className)}>
      <span
        className="block h-full rounded-full bg-foreground/45 transition-[width] duration-300"
        style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
      />
    </span>
  )
}

/**
 * A row of the list: what uses the processor and memory, then its share of
 * the processor and the memory it holds. One that shows a session selects
 * it when clicked.
 */
function UsageRow({
  icon,
  name,
  usage,
  onClick,
  testId,
}: {
  icon: ReactNode
  name: string
  usage: ProcessUsage
  onClick?: () => void
  testId: string
}) {
  const content = (
    <>
      {icon}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="w-9 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {formatCpu(usage.cpu)}
      </span>
      <span className="w-14 shrink-0 text-right text-xs tabular-nums">
        {formatMemory(usage.memory)}
      </span>
    </>
  )
  const className = 'flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-sm'
  if (onClick === undefined) {
    return (
      <div className={className} data-testid={testId}>
        {content}
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        className,
        'cursor-default outline-hidden hover:bg-accent focus-visible:bg-accent',
      )}
      data-testid={testId}
    >
      {content}
    </button>
  )
}

/** A separator across the whole list. */
function ListSeparator() {
  return <Separator className="-mx-1 my-1 data-horizontal:w-auto" />
}

/**
 * The list the readout opens: the running sessions under their projects,
 * then the chats, each picking its session; Hoot itself, and the OpenCode
 * servers it runs while there are any; then the computer's memory.
 */
function UsageList({ sample, onPick }: { sample: UsageSample; onPick: () => void }) {
  const { projects, sessions, savedSessions, chats } = useAppStore(
    useShallow((state) => ({
      projects: state.projects,
      sessions: state.sessions,
      savedSessions: state.savedSessions,
      chats: state.chats,
    })),
  )
  const selectSession = useAppStore((state) => state.selectSession)
  const groups = useMemo(
    () =>
      usageGroups(sample, { projects, sessions }, (session) =>
        shownSessionName({ savedSessions, chats }, session),
      ),
    [sample, projects, sessions, savedSessions, chats],
  )
  const AppIcon = api.windowControls === 'custom' ? AppWindowIcon : AppWindowMacIcon
  return (
    <div className="flex flex-col">
      {groups.map((group) => (
        <div key={group.key} className="flex flex-col" data-testid="usage-group">
          <div className="px-1.5 pt-1.5 pb-0.5 text-xs text-muted-foreground">{group.name}</div>
          {group.rows.map((row) => (
            <UsageRow
              key={row.session.id}
              icon={
                <>
                  <StateLight state={sessionState(row.session)} />
                  <ToolIcon toolId={row.session.toolId} className="size-3.5 shrink-0" />
                </>
              }
              name={row.name}
              usage={row.usage}
              onClick={() => {
                selectSession(row.session.id)
                onPick()
              }}
              testId="usage-session"
            />
          ))}
        </div>
      ))}
      {groups.length > 0 && <ListSeparator />}
      <UsageRow
        icon={<AppIcon className="size-3.5 shrink-0 text-muted-foreground" />}
        name="Hoot"
        usage={sample.app}
        testId="usage-app"
      />
      {sample.openCode && (
        <UsageRow
          icon={<ToolIcon toolId="opencode" className="size-3.5 shrink-0" />}
          name="OpenCode server"
          usage={sample.openCode}
          testId="usage-opencode"
        />
      )}
      <ListSeparator />
      <div className="flex items-center gap-2 px-1.5 py-1 text-xs" data-testid="usage-system">
        <span className="text-muted-foreground">{api.thisComputer}</span>
        <Bar value={(sample.system.used / sample.system.total) * 100} className="flex-1" />
        <span className="tabular-nums">{formatSystemMemory(sample.system)}</span>
      </div>
    </div>
  )
}

/**
 * The readout beside Settings: the memory Hoot and its sessions hold, which
 * opens the list of what each of them uses. It looks while the sidebar is
 * open, and shows only once a look found something. `className` places it
 * in its row.
 */
export function UsageButton({ className }: { className?: string }) {
  const active = useAppStore((state) => state.sidebarOpen)
  const [open, setOpen] = useState(false)
  const sample = useUsageSample(active, open)
  if (sample === null) return null
  return (
    // While the list is open, Base UI puts hidden focus guards beside the
    // readout. Inside this element they leave the readout's place in its
    // row as it was, so a `last:` class still applies and nothing moves as
    // the list opens and closes.
    <div className={cn('flex shrink-0', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className="flex h-7 cursor-default items-center gap-1 rounded-md px-1.5 text-xs text-sidebar-foreground/60 tabular-nums outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
              data-testid="usage-button"
            />
          }
        >
          <MemoryStickIcon className="size-3.5" />
          <span className="sr-only">Memory</span>
          {/*
            Room for a total in three digits of MB or below 10 GB, so that
            a new one, which a look may bring just as the list opens, moves
            neither the readout nor its list.
          */}
          <span className="grid">
            <span className="invisible col-start-1 row-start-1">000 MB</span>
            <span className="col-start-1 row-start-1 text-center">
              {formatMemory(totalMemory(sample))}
            </span>
          </span>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          alignOffset={-8}
          sideOffset={6}
          className="max-h-(--available-height) w-80 gap-0 overflow-y-auto p-1 [app-region:no-drag]"
          data-testid="usage-list"
        >
          <UsageList sample={sample} onPick={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
    </div>
  )
}
