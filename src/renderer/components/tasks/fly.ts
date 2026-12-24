import { flushSync } from 'react-dom'
import { useAppStore } from '../../store/app-store'

/** The attribute an issue's row in the work list has, with the issue's id. */
export const WORK_ROW = 'data-work-row'

/** The room the work list's rows have over their title's line (see `ROW_LAYOUT`). */
export const ROW_PAD = 8

/** What marks a row of the work list without that room, nor any under the line (see `CompactRow`). */
export const COMPACT_ROW = 'data-compact-row'

/** An issue's row in the work list; `null` while the page does not have it. */
export const rowOf = (issueId: number): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[${WORK_ROW}="${issueId}"]`)

/** What marks the part of the work list that scrolls. */
export const WORK_SCROLL = 'data-work-scroll'

/** What marks the window while an issue glides, which the page's styles of the glide go by. */
const FLIGHT = 'work-flight'

/** Whether the system asks for less motion. */
const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Scrolls the part of the work list `row` is in, and nothing around it, as
 * little as shows the row whole.
 */
function reveal(row: HTMLElement): void {
  const scroller = row.closest<HTMLElement>(`[${WORK_SCROLL}]`)
  if (scroller === null) return
  const room = scroller.getBoundingClientRect()
  const at = row.getBoundingClientRect()
  if (at.top < room.top) scroller.scrollTop -= room.top - at.top
  else if (at.bottom > room.bottom) scroller.scrollTop += at.bottom - room.bottom
}

/**
 * Applies `commit`, which takes `from` off the page, or empties it, and lists
 * the issue in the work list, with `from` gliding into the issue's row over
 * everything else, the list scrolled to show it; at once where motion is
 * reduced. Where the list does not show, `from` fades where it is.
 */
export function flyToRow(from: Element | null, issueId: number, commit: () => void): void {
  if (
    !(from instanceof HTMLElement) ||
    typeof document.startViewTransition !== 'function' ||
    reducedMotion()
  ) {
    commit()
    return
  }
  const name = `work-${issueId}`
  // What it was, as the page is now, carries the name its row has once committed.
  from.style.viewTransitionName = name
  if (from.hasAttribute(COMPACT_ROW)) {
    // With the room its row has once committed, which moves nothing around it:
    // their titles then lie on each other as the one fades into the other.
    from.style.height = `${from.offsetHeight + 2 * ROW_PAD}px`
    from.style.marginBlock = `${-ROW_PAD}px`
  }
  const lift = document.createElement('style')
  lift.textContent =
    `::view-transition-group(${name}) { z-index: 1; border-radius: 12px; background: var(--background); }` +
    `::view-transition-image-pair(${name}) { overflow: clip; border-radius: 12px; animation: work-lift 360ms cubic-bezier(0.3, 0, 0, 1) both; }`
  document.head.append(lift)
  document.documentElement.classList.add(FLIGHT)
  let row: HTMLElement | null = null
  const transition = document.startViewTransition(() => {
    // What stays of it on the page, such as an emptied title, is not the row.
    from.style.viewTransitionName = ''
    flushSync(commit)
    const landing = rowOf(issueId)
    // A row the narrow page keeps out of sight is not there to land in.
    if (landing === null || landing.getClientRects().length === 0) return
    reveal(landing)
    landing.style.viewTransitionName = name
    row = landing
  })
  void transition.finished.finally(() => {
    lift.remove()
    document.documentElement.classList.remove(FLIGHT)
    if (row !== null) row.style.viewTransitionName = ''
  })
}

/** What marks the window while a terminal grows into its session's page, which its styles go by. */
const ZOOM = 'session-zoom'

/**
 * Shows the page of session `sessionId`, the terminal `from` shows it in,
 * such as an issue's panel's, growing into the page's: its text as it is,
 * not stretched, the page changing around it; at once where motion is
 * reduced.
 */
export function zoomIntoSession(sessionId: string, from: HTMLElement | null): void {
  const show = () => useAppStore.getState().selectSession(sessionId)
  if (from === null || typeof document.startViewTransition !== 'function' || reducedMotion()) {
    show()
    return
  }
  from.style.viewTransitionName = ZOOM
  document.documentElement.classList.add(ZOOM)
  let to: HTMLElement | null = null
  const transition = document.startViewTransition(() => {
    from.style.viewTransitionName = ''
    flushSync(show)
    to = document.querySelector<HTMLElement>(
      `[data-testid=session][data-session-id="${CSS.escape(sessionId)}"] > [data-testid=terminal-area]`,
    )
    if (to !== null) to.style.viewTransitionName = ZOOM
  })
  void transition.finished.finally(() => {
    document.documentElement.classList.remove(ZOOM)
    if (to !== null) to.style.viewTransitionName = ''
  })
}
