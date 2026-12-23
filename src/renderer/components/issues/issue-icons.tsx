import {
  CircleCheckIcon,
  CircleIcon,
  CircleXIcon,
  ContrastIcon,
  EllipsisIcon,
  SignalHighIcon,
  SquareExclamationPointIcon,
  type LucideIcon,
} from 'lucide-react'
import type { IssuePriority, IssueStatus } from '../../../shared/issues'
import { cn } from '../../lib/utils'

const STATUS_ICONS: Record<IssueStatus, { Icon: LucideIcon; color: string }> = {
  todo: { Icon: CircleIcon, color: 'text-muted-foreground' },
  in_progress: { Icon: ContrastIcon, color: 'text-amber-500' },
  done: { Icon: CircleCheckIcon, color: 'text-indigo-500 dark:text-indigo-400' },
  canceled: { Icon: CircleXIcon, color: 'text-muted-foreground' },
}

/** The bars of low to high, thick enough to count at the size of a row's icons. */
const BARS = 'stroke-3 text-foreground/80'

/**
 * The icon of each priority. Low and medium also show the bars they lack,
 * faint, so that a level reads without its label, as on a task's row.
 */
const PRIORITY_ICONS: Record<IssuePriority, { Icon: LucideIcon; look: string }> = {
  0: { Icon: EllipsisIcon, look: 'text-muted-foreground' },
  1: { Icon: SquareExclamationPointIcon, look: 'text-orange-500' },
  2: { Icon: SignalHighIcon, look: BARS },
  3: { Icon: SignalHighIcon, look: `${BARS} [&>:nth-child(n+4)]:opacity-30` },
  4: { Icon: SignalHighIcon, look: `${BARS} [&>:nth-child(n+3)]:opacity-30` },
}

/** The icon of a status, in its color, as Linear draws them. */
export function StatusIcon({ status, className }: { status: IssueStatus; className?: string }) {
  const { Icon, color } = STATUS_ICONS[status]
  return (
    <Icon
      aria-hidden
      className={cn('size-4 shrink-0', color, className)}
      data-slot="status-icon"
      data-status={status}
    />
  )
}

/** The icon of a priority: bars for low to high, a warning for urgent, dots for none. */
export function PriorityIcon({
  priority,
  className,
}: {
  priority: IssuePriority
  className?: string
}) {
  const { Icon, look } = PRIORITY_ICONS[priority]
  return (
    <Icon
      aria-hidden
      className={cn('size-4 shrink-0', look, className)}
      data-slot="priority-icon"
      data-priority={priority}
    />
  )
}
