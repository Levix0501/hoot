import type { ComponentProps } from 'react'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import { sidebarDocks } from '../store/window-columns'
import { Sidebar } from './ui/sidebar'

/** How what is out over the page stands out from it: by the line that menus have, and a wider shadow. */
export const FLOATING_CLASS = 'border-foreground/10 shadow-xl dark:shadow-black/50'

/**
 * What is at the window's left side, on its frame: the sidebar, or the list of
 * the settings' pages in its place. It slides out of the window when collapsed,
 * and back in when expanded. Where the window has no column for it, it comes
 * out over the page instead, as a card where the main area's are, whose right
 * edge the sidebar's width gives.
 */
export function FrameSidebar({ className, ...props }: ComponentProps<typeof Sidebar>) {
  const floats = useAppStore((state) => !sidebarDocks(state.columns))
  return (
    <Sidebar
      className={cn(
        'h-auto sidebar-colors group-data-[side=left]:border-r-0',
        className,
        floats && [
          FLOATING_CLASS,
          'top-10 bottom-2 z-40 rounded-2xl border group-data-[side=left]:border-r *:data-[slot=sidebar-inner]:rounded-[inherit] data-[side=left]:left-2',
          // Put away, it is far enough out that its shadow is too.
          'data-[side=left]:group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1-3rem)]',
        ],
      )}
      {...props}
    />
  )
}
