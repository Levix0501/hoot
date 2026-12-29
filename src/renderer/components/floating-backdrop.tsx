import { useEffect } from 'react'
import { OPEN_OVERLAY } from '../lib/overlay-focus'
import { FLOATING, useAppStore } from '../store/app-store'

/** Whether a key was pressed in a field of what is out over the page, which has a use for Esc. */
function inFloatingField(event: KeyboardEvent): boolean {
  // The field itself, also in a shadow root, as one of the file tree is.
  const [target] = event.composedPath()
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea')) &&
    event.composedPath().some((node) => node instanceof Element && node.matches(FLOATING))
  )
}

/**
 * What lies between the page and the sidebar or the file tree while one of
 * these is out over it (see `floating`): a press beside it puts it away, and
 * does nothing else, as with an open menu, on the window's top row too, which
 * does not drag the window meanwhile. So does Esc, wherever the keyboard focus
 * is, a terminal included, unless a menu, a dialog or a field there has a use
 * for it. Pressing it leaves the keyboard focus where it is.
 */
export function FloatingBackdrop() {
  const shown = useAppStore((state) => state.floating !== null)
  const closeFloating = useAppStore((state) => state.closeFloating)

  useEffect(() => {
    if (!shown) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      if (document.querySelector(OPEN_OVERLAY) !== null || inFloatingField(event)) return
      event.preventDefault()
      // Not for the terminal's program, nor for the settings, which it would leave.
      event.stopImmediatePropagation()
      closeFloating()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [shown, closeFloating])

  if (!shown) return null
  return (
    <div
      // After the page, whose rows drag the window: what comes last has its say on that.
      className="fixed inset-0 z-30 [app-region:no-drag]"
      onMouseDown={(event) => event.preventDefault()}
      onClick={closeFloating}
      onContextMenu={(event) => {
        event.preventDefault()
        closeFloating()
      }}
      data-testid="floating-backdrop"
    />
  )
}
