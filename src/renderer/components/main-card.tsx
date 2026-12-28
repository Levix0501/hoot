import type { ReactNode } from 'react'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import { SidebarInset } from './ui/sidebar'

/**
 * The card on the window's frame that the main area lies on, and in the
 * settings the page shown: 8px from the window's right and bottom edges. The
 * window's buttons on Windows are above it, not in its rows.
 */
export const CARD_CLASS =
  'mr-2 mb-2 min-w-0 overflow-clip rounded-2xl border bg-background shadow-xs/5 [--window-controls-width:0px]'

/** Where the main area's card starts, in CSS pixels from the window's top: its upper line is the last of the row of tabs. */
export const MAIN_CARD_TOP = 39

/** The lower corners of the main area's card that something in it reaches. */
export interface CardCorners {
  left: boolean
  right: boolean
}

/**
 * Which lower corners of the main area's card `element`, in it, reaches, up
 * to the card's line, which is 1px wide.
 */
export function cardCorners(element: Element): CardCorners {
  const card = element.closest('[data-slot=sidebar-inset]')?.getBoundingClientRect()
  const { left, right, bottom } = element.getBoundingClientRect()
  if (card === undefined || bottom < card.bottom - 1.5) return { left: false, right: false }
  return { left: left < card.left + 1.5, right: right > card.right - 1.5 }
}

/** The class that rounds each of an element's lower corners as the card is inside its line. */
export const CARD_CORNER_CLASS: Record<keyof CardCorners, string> = {
  left: 'rounded-bl-[calc(--theme(--radius-2xl)-1px)]',
  right: 'rounded-br-[calc(--theme(--radius-2xl)-1px)]',
}

/**
 * The main area's card, beside the sidebar, or while that is closed, as far
 * from the window's left edge as from the right one. Its upper line goes on
 * around the chosen tab, which runs into it. While that tab is at its corner,
 * its left side goes straight on as the tab's, without a round corner between
 * the two.
 */
export function MainCard({ children }: { children: ReactNode }) {
  const sidebarOpen = useAppStore((state) => state.sidebarOpen)
  return (
    <SidebarInset
      className={cn(
        CARD_CLASS,
        '@container/main -mt-px transition-[margin] duration-200 ease-linear group-has-data-at-corner/sidebar-wrapper:rounded-tl-none',
        !sidebarOpen && 'ml-2',
      )}
    >
      {children}
    </SidebarInset>
  )
}
