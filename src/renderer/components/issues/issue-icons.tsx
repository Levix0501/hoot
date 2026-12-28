import {
  AlertSquareIcon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  CircleIcon,
  EllipsisIcon,
  FullSignalIcon,
  Progress03Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { IssuePriority, IssueStatus } from '../../../shared/issues'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'

const STATUS_ICONS: Record<IssueStatus, { icon: IconSvgElement; look: string }> = {
  todo: { icon: CircleIcon, look: 'text-muted-foreground' },
  // Its half disc is only filled: a line around it as well would reach the ring.
  in_progress: { icon: Progress03Icon, look: 'text-amber-500 [&>path]:stroke-none' },
  done: { icon: CheckmarkCircle02Icon, look: 'text-blue-500' },
  canceled: { icon: CancelCircleIcon, look: 'text-muted-foreground' },
}

/** The bars of low to high, which the icon has from the tallest to the shortest. */
const BARS = 'text-foreground/80'

/**
 * The icon of each priority. Low and medium also show the bars they lack,
 * faint, so that a level reads without its label, as on a task's row.
 */
const PRIORITY_ICONS: Record<IssuePriority, { icon: IconSvgElement; look: string }> = {
  0: { icon: EllipsisIcon, look: 'text-muted-foreground' },
  1: { icon: AlertSquareIcon, look: 'text-amber-500' },
  2: { icon: FullSignalIcon, look: BARS },
  3: { icon: FullSignalIcon, look: `${BARS} [&>:first-child]:opacity-30` },
  4: { icon: FullSignalIcon, look: `${BARS} [&>:nth-child(-n+2)]:opacity-30` },
}

/** The icon of a status, in its color, as Linear draws them. */
export function StatusIcon({ status, className }: { status: IssueStatus; className?: string }) {
  const { icon, look } = STATUS_ICONS[status]
  return (
    <Icon
      icon={icon}
      aria-hidden
      className={cn('size-4 shrink-0', look, className)}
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
  const { icon, look } = PRIORITY_ICONS[priority]
  return (
    <Icon
      icon={icon}
      aria-hidden
      className={cn('size-4 shrink-0', look, className)}
      data-slot="priority-icon"
      data-priority={priority}
    />
  )
}
