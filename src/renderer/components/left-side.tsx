import type { PanelFolder } from '../../shared/files'
import { cn } from '../lib/utils'
import { leftSession, pageTab, useAppStore } from '../store/app-store'
import { tabStrip } from '../store/session-order'
import { CARD_CLASS } from './main-card'
import { StartPage } from './new-tab-page'
import { SessionBody } from './session-body'
import { cardAnchor, LEFT_SIDE_CARD } from './window-row'

/** Whether `target` sits inside a control that opens or focuses a page on the right side. */
function opensRight(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-opens-right]') !== null
}

/**
 * The left side of the main area for a folder: a card with the session of an
 * agent there, or while there is none, or the user asked for another, the
 * page that one is started from (see `StartPage`). Its title is above it, in
 * the window's top row (see `MainHeader`). Pressing anywhere in it, or the
 * keyboard focus going into it, has the user be there. With a `hiddenWidth`,
 * in CSS pixels, it is as wide as that, out of sight and in nothing's way.
 */
export function LeftSide({
  folder,
  hiddenWidth,
}: {
  folder: PanelFolder
  hiddenWidth: number | null
}) {
  const session = useAppStore((state) => leftSession(state, tabStrip(folder)))
  const here = useAppStore((state) => pageTab(state, state.currentPage) === null)
  const focusLeft = useAppStore((state) => state.focusLeft)
  return (
    <section
      className={cn(
        CARD_CLASS,
        'flex min-h-0 flex-1 flex-col',
        hiddenWidth !== null && 'absolute inset-y-0 left-0 opacity-0',
      )}
      style={{ ...cardAnchor(LEFT_SIDE_CARD), width: hiddenWidth ?? undefined }}
      onPointerDownCapture={(event) => {
        if (!here && event.button === 0 && !opensRight(event.target)) focusLeft()
      }}
      onFocus={(event) => {
        // Not in a menu or dialog of what it shows, which is elsewhere in the page.
        if (!here && event.currentTarget.contains(event.target) && !opensRight(event.target)) {
          focusLeft(false)
        }
      }}
      data-card=""
      data-left-side=""
      data-testid="left-side"
      data-focused={here}
    >
      {session === null ? (
        <StartPage key={tabStrip(folder)} folder={folder} focused={here} />
      ) : (
        <SessionBody session={session} focused={here} />
      )}
    </section>
  )
}
