import type { CSSProperties } from 'react'
import { projectInitials } from '../lib/project-badge'
import { cn } from '../lib/utils'

/**
 * A project's badge, as the sidebar's column of projects shows it: one or
 * two characters of its name (see `projectInitials`) on a color of its own,
 * of `hue` (see `projectHue`), 32px square with rounded corners. `className`
 * adds to it, as the ring of the project chosen in the column, which may go
 * by the same hue (`--hue`).
 */
export function ProjectBadge({
  name,
  hue,
  className,
  testId,
}: {
  name: string
  hue: number
  className?: string
  testId?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-[10px] text-xs leading-none font-semibold tracking-[0.01em]',
        'bg-[oklch(0.93_0.045_var(--hue))] text-[oklch(0.42_0.11_var(--hue))] dark:bg-[oklch(0.36_0.06_var(--hue))] dark:text-[oklch(0.9_0.07_var(--hue))]',
        className,
      )}
      style={{ '--hue': hue } as CSSProperties}
      data-testid={testId}
    >
      {projectInitials(name)}
    </span>
  )
}
