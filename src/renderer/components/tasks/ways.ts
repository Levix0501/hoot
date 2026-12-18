import { useEffect } from 'react'
import { useIssueChat, type ChatWay } from '../../store/issue-chat-store'

/**
 * Whether `target` is in a menu, a picker or a dialog, which show apart
 * from what opened them and leave the way in use as it was.
 */
const inPopup = (target: Element): boolean =>
  target.closest(
    '[role=menu], [role=listbox], [role=dialog], [role=presentation], [data-slot$=-content], [data-slot$=-popup]',
  ) !== null

/** Whether a menu or a picker is open, by the button that opened it. */
const popupOpen = (): boolean =>
  document.querySelector('[aria-haspopup][aria-expanded=true]') !== null

/** The way of writing issues that `target` is part of, as its `data-way` says; `null` for none. */
const wayOf = (target: Element): ChatWay | null => {
  const way = target.closest('[data-way]')?.getAttribute('data-way')
  return way === 'agent' || way === 'manual' ? way : null
}

/**
 * How long after a press the keyboard coming back to what opened a menu or
 * a picker is taken for the menu closing on that press.
 */
const RETURN_MS = 600

/**
 * Follows the way of writing issues in use (see `useWayInUse`): the one a
 * press or the keyboard goes into, until either goes elsewhere, or Esc
 * takes the keyboard out of it.
 */
export function useFollowWayInUse(): void {
  useEffect(() => {
    // The last press that closed a menu or a picker, and the way it was on.
    let pressed: { at: number; way: ChatWay | null } | null = null
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element) || inPopup(target)) return
      const way = wayOf(target)
      pressed = popupOpen() ? { at: performance.now(), way } : null
      useIssueChat.getState().setUsing(way)
    }
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof Element) || inPopup(target)) return
      const way = wayOf(target)
      // A menu or a picker closed by a press elsewhere gives the keyboard
      // back to what opened it: the press is what counts, and where it went
      // into neither way, the keyboard leaves again.
      if (pressed !== null && way !== pressed.way && performance.now() - pressed.at < RETURN_MS) {
        if (pressed.way === null && target instanceof HTMLElement) target.blur()
        return
      }
      useIssueChat.getState().setUsing(way)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Once Esc did what it does where the keyboard is.
      setTimeout(() => {
        const now = document.activeElement
        if (now === null || wayOf(now) === null) useIssueChat.getState().setUsing(null)
      })
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('keydown', onKeyDown, true)
      // Neither is in use as the page shows again.
      useIssueChat.getState().setUsing(null)
    }
  }, [])
}

/**
 * The way of writing issues in use, which shows in full while the other
 * folds down to its first line: the one a press or the keyboard is in;
 * else, the issue written by hand where it was used last and holds
 * something; else the agent where something was said to it or is being
 * written; else the issue written by hand where it holds something; else
 * neither, and both show in full.
 */
export function useWayInUse(): ChatWay | null {
  return useIssueChat((state) => {
    if (state.using !== null) return state.using
    const written = state.manual.title.trim() !== '' || state.manual.body.trim() !== ''
    if (state.lastUsed === 'manual' && written) return 'manual'
    if (
      state.entries.length > 0 ||
      state.work !== null ||
      state.text.trim() !== '' ||
      state.composing.length > 0
    ) {
      return 'agent'
    }
    return written ? 'manual' : null
  })
}
