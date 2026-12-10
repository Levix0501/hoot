import { cn } from '../lib/utils'

/**
 * How many issues are neither done nor canceled, as the sidebar's Issues
 * group shows it right of its title while collapsed; nothing when there are
 * none.
 */
export function OpenIssueCount({
  count,
  className,
  testId,
}: {
  count: number
  className?: string
  testId: string
}) {
  if (count === 0) return null
  return (
    <span
      className={cn(
        'shrink-0 rounded-full bg-sidebar-foreground/10 px-1.5 text-xs font-medium tabular-nums',
        className,
      )}
      data-testid={testId}
    >
      {count}
    </span>
  )
}
