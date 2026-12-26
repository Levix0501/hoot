/** Whether `target` is in a menu, a dialog or another popup, which Base UI puts apart from the page. */
const inPopup = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[data-base-ui-portal]') !== null

/**
 * What in the page had the keyboard focus before the open menus and dialogs
 * took it; `null` when nothing had it.
 */
let focusedBefore: HTMLElement | null = null

document.addEventListener('focusout', (event) => {
  if (inPopup(event.target)) return
  // While the window is without the focus, a dialog that opens takes it with
  // no event, so what had it as the window lost it counts.
  const taken = inPopup(event.relatedTarget) || !document.hasFocus()
  // The element itself, also in a shadow root, as a row of the file tree is.
  const [left] = event.composedPath()
  focusedBefore = taken && left instanceof HTMLElement ? left : null
})
document.addEventListener('focusin', (event) => {
  if (!inPopup(event.target)) focusedBefore = null
})

/** A menu or dialog that is open, as Base UI marks its popup. */
export const OPEN_OVERLAY = ':is([role="menu"], [role="dialog"], [role="alertdialog"])[data-open]'

/** Whether an open menu or dialog has the keyboard focus, which nothing under it takes meanwhile. */
export function overlayHasFocus(): boolean {
  return document.activeElement?.closest(OPEN_OVERLAY) != null
}

/**
 * Where a menu or dialog moves the keyboard focus when it closes to give it
 * back: to what had it before, or nowhere once that is gone, such as the row
 * whose menu closed its session. Base UI by itself would then move it to
 * what had it before some earlier menu, often a button that only shows under
 * the pointer.
 */
export function focusBeforeOverlays(): HTMLElement | false {
  return focusedBefore?.isConnected ? focusedBefore : false
}
