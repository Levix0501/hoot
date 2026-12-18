import { flushSync } from 'react-dom'

/** The attribute an issue's row in the work list has, with the issue's id. */
export const WORK_ROW = 'data-work-row'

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
    const landing = document.querySelector<HTMLElement>(`[${WORK_ROW}="${issueId}"]`)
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
