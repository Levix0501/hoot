import type { ReactNode, Ref } from 'react'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import { SidebarInset } from './ui/sidebar'

/**
 * A card on the window's frame, as those of the main area are and the one
 * that the page of the settings shown lies on. The window's buttons on
 * Windows are above it, not in its rows. It is marked `data-card`, by which
 * what is in it finds it (see `cardCorners`).
 */
export const CARD_CLASS =
  'min-w-0 overflow-clip rounded-2xl border bg-background shadow-xs/5 [--window-controls-width:0px]'

/** Where the main area's cards start, in CSS pixels from the window's top: right below its top row. */
export const MAIN_CARD_TOP = 40

/**
 * The row at the top of each of the main area's cards, over a line: its blank
 * parts drag the window.
 */
export const CARD_HEADER_CLASS = 'flex h-13 shrink-0 items-center border-b'

/** The room that row leaves at its right end for the buttons that lie over it, by how many do. */
export const BUTTONS_ROOM_CLASS = ['pe-2', 'pe-11', 'pe-19'] as const

/** The lower corners of a card that something in it reaches. */
export interface CardCorners {
  left: boolean
  right: boolean
}

/**
 * Which lower corners of its card `element` reaches, up to the card's line,
 * which is 1px wide.
 */
export function cardCorners(element: Element): CardCorners {
  const card = element.closest('[data-card]')?.getBoundingClientRect()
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
 * The main area, right of the sidebar: its cards lie on the window's frame,
 * side by side, 8px from the window's right and bottom edges, and while the
 * sidebar is closed, from its left one too.
 */
export function MainFrame({ children, ref }: { children: ReactNode; ref: Ref<HTMLElement> }) {
  const sidebarOpen = useAppStore((state) => state.sidebarOpen)
  return (
    <SidebarInset
      ref={ref}
      className={cn(
        // What is in it takes its width from the main area's, in `cqw`.
        '@container/main mr-2 mb-2 min-w-0 flex-row bg-transparent transition-[margin] duration-200 ease-linear',
        !sidebarOpen && 'ml-2',
      )}
      data-main-area=""
    >
      {children}
    </SidebarInset>
  )
}
