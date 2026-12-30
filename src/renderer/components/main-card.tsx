import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { cn } from '../lib/utils'
import { sidebarDocked, useAppStore } from '../store/app-store'
import { useRightSideStore } from '../store/right-side-store'
import { SidebarInset } from './ui/sidebar'

/**
 * A card on the window's frame, as those of the main area are. The window's
 * buttons on Windows are above it, not in its rows. It is marked `data-card`,
 * by which what is in it finds it (see `cardCorners`).
 */
export const CARD_CLASS =
  'min-w-0 overflow-clip rounded-2xl border bg-background shadow-xs/5 [--window-controls-width:0px]'

/** Where the main area's cards start, in CSS pixels from the window's top: right below its top row. */
export const MAIN_CARD_TOP = 40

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
 * sidebar is not beside them, from its left one too.
 */
export function MainFrame({ children }: { children: ReactNode }) {
  const docked = useAppStore(sidebarDocked)
  const ref = useRef<HTMLElement>(null)

  // Its width, by which the right side has room for the file tree or not.
  useLayoutEffect(() => {
    const main = ref.current
    if (main === null) return
    const measure = () =>
      useRightSideStore.setState({ mainWidth: main.getBoundingClientRect().width })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(main)
    return () => observer.disconnect()
  }, [])

  return (
    <SidebarInset
      ref={ref}
      className={cn(
        // What is in it takes its width from the main area's, in `cqw`.
        '@container/main mr-2 mb-2 min-w-0 flex-row bg-transparent transition-[margin] duration-200 ease-linear',
        !docked && 'ml-2',
      )}
      data-main-area=""
    >
      {children}
    </SidebarInset>
  )
}
