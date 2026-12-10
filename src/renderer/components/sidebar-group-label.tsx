import { ChevronRightIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../lib/utils'
import { CollapsibleTrigger } from './ui/collapsible'
import { SidebarGroupLabel } from './ui/sidebar'

/**
 * A group's action, which shows only while the pointer is on the group's
 * title row or the keyboard focus is in it, with an icon as large as the
 * title's chevron rather than a row's. The row marks itself `group/title`.
 */
export const GROUP_ACTION =
  'opacity-0 group-hover/title:opacity-100 group-has-focus-visible/title:opacity-100 [&>svg]:size-3.5'

/**
 * What the end of a group's title row shows while the group is collapsed,
 * hidden while the group's action shows in its place.
 */
export const HIDDEN_UNDER_GROUP_ACTION =
  'ml-auto group-hover/title:hidden group-has-focus-visible/title:hidden'

/**
 * The title of one of the sidebar's groups, which expands and collapses the
 * group: its name, then a chevron, which points down while the group is
 * expanded and at the name while it is collapsed, and shows while the group
 * is collapsed, or while the pointer is on the title's row or the keyboard
 * focus is in it; then `end`, what sums up the group while it is collapsed,
 * at the row's right end (see `HIDDEN_UNDER_GROUP_ACTION`). The title's row,
 * around it and the action, marks itself `group/title`.
 */
export function GroupLabel({
  name,
  expanded,
  end,
  testId,
  className,
  ...props
}: ComponentProps<'div'> & {
  name: string
  expanded: boolean
  end?: ReactNode
  testId: string
}) {
  return (
    <SidebarGroupLabel
      render={<CollapsibleTrigger />}
      className={cn('w-full cursor-default gap-1.5', className)}
      data-testid={`${testId}-label`}
      {...props}
    >
      {name}
      {/*
        It turns as the group slides. Its box turns rather than the icon
        itself, which Chromium would turn without the GPU.
      */}
      <span
        className={cn(
          'flex shrink-0 transition-[rotate] duration-200 ease-linear motion-reduce:duration-0',
          expanded &&
            'rotate-90 opacity-0 group-hover/title:opacity-100 group-has-focus-visible/title:opacity-100',
        )}
        data-testid={`${testId}-chevron`}
      >
        <ChevronRightIcon className="size-3.5" />
      </span>
      {end}
    </SidebarGroupLabel>
  )
}
