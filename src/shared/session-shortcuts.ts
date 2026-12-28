/** A way from a pane to the one next to it, which the arrow keys name. */
export type Direction = 'left' | 'right' | 'up' | 'down'

/** A session command, or the settings, bound to a keyboard shortcut. */
export type SessionShortcut =
  | { kind: 'select'; index: number }
  | { kind: 'next' }
  | { kind: 'previous' }
  | { kind: 'back' }
  | { kind: 'forward' }
  | { kind: 'close' }
  | { kind: 'settings' }
  | { kind: 'files' }
  | { kind: 'chat' }
  | { kind: 'new-tab' }
  | { kind: 'split'; side: 'right' | 'bottom' }
  | { kind: 'focus-pane'; direction: Direction }
  | { kind: 'move-divider'; direction: Direction }
  | { kind: 'equalize-panes' }
  | { kind: 'zoom-pane' }

type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing'
>

/** The direction of an arrow key, by the key. */
const ARROWS: Readonly<Record<string, Direction>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
}

/**
 * The digit from 1 to 9 that a key stands for, by its place on the number
 * row, whatever it types there, or by what it types; `null` for the others.
 */
export function digitOf({ code, key }: Pick<KeyboardEvent, 'code' | 'key'>): number | null {
  const digit = /^Digit([1-9])$/.exec(code)?.[1] ?? /^[1-9]$/.exec(key)?.[0]
  return digit === undefined ? null : Number(digit)
}

/**
 * The session command of a key press: ⌘1–⌘9 select the session at that place
 * in the sidebar, ⌘⇧] and ⌘⇧[ the next and previous session, ⌘[ and ⌘] go
 * back and forward among the pages shown (sessions, files, web pages, the
 * projects' own, new tabs and the settings), ⌘T opens a new tab, ⌘W closes
 * the current one, ⌘, shows the settings, ⌘⇧E shows or hides the file
 * panel, and ⌘⇧J shows the agent's session as a chat or its terminal again.
 * The panes take the keys of Ghostty's splits:
 * ⌘D splits the focused pane to the right and ⌘⇧D downward, ⌘⌥ and an arrow
 * focus the pane next to it that way, ⌘⌃ and an arrow move its divider that
 * way, ⌘⌃= shares the room evenly, and ⌘⇧↩ zooms it. The agent's session,
 * left of the panes, is one more of them to those with an arrow, and on it
 * ⌘⇧↩ shows or hides what is on its right.
 * Digits are matched by the key's position on the number row, the other keys
 * by the character they type.
 */
export function sessionShortcut(event: ShortcutKeyEvent): SessionShortcut | null {
  if (!event.metaKey || event.isComposing) return null
  const arrow = ARROWS[event.key]
  if (event.altKey || event.ctrlKey) {
    if (event.shiftKey || (event.altKey && event.ctrlKey)) return null
    if (arrow !== undefined) {
      return event.altKey
        ? { kind: 'focus-pane', direction: arrow }
        : { kind: 'move-divider', direction: arrow }
    }
    if (event.ctrlKey && (event.code === 'Equal' || event.key === '=')) {
      return { kind: 'equalize-panes' }
    }
    return null
  }
  const key = event.key.toLowerCase()
  if (event.shiftKey) {
    if (key === ']' || key === '}') return { kind: 'next' }
    if (key === '[' || key === '{') return { kind: 'previous' }
    if (key === 'e') return { kind: 'files' }
    if (key === 'j') return { kind: 'chat' }
    if (key === 'd') return { kind: 'split', side: 'bottom' }
    if (key === 'enter') return { kind: 'zoom-pane' }
    return null
  }
  if (key === '[') return { kind: 'back' }
  if (key === ']') return { kind: 'forward' }
  if (key === 't') return { kind: 'new-tab' }
  if (key === 'w') return { kind: 'close' }
  if (key === ',') return { kind: 'settings' }
  if (key === 'd') return { kind: 'split', side: 'right' }
  const digit = digitOf(event)
  return digit === null ? null : { kind: 'select', index: digit - 1 }
}
