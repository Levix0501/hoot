import type { PrimaryModifier } from '../../shared/shortcuts'

/**
 * A command of the file tree's keys: open the focused file with its editor
 * focused, rename the focused entry, delete the selected entries, or take
 * back the last move.
 */
export type FileTreeShortcut = 'open' | 'rename' | 'delete' | 'undo'

type FileTreeKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'repeat'
>

/**
 * The command of a key pressed in the file tree, outside the field of a row
 * that takes a name, as in the platform's file manager and in VS Code. On
 * macOS, as in Finder, Return renames, ⌘↓ opens, ⌘⌫ deletes and ⌘Z undoes. On
 * Windows and Linux, as in File Explorer, Enter opens, Delete deletes and
 * Ctrl+Z undoes. F2 renames on every platform. A held key renames, deletes or
 * undoes once.
 */
export function fileTreeShortcut(
  event: FileTreeKeyEvent,
  modifier: PrimaryModifier,
): FileTreeShortcut | null {
  if (event.isComposing) return null
  if (event.key === 'F2') {
    const isAlone = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
    return isAlone && !event.repeat ? 'rename' : null
  }
  if (modifier === 'meta') {
    if (event.ctrlKey || event.altKey || event.shiftKey) return null
    if (!event.metaKey) return event.key === 'Enter' && !event.repeat ? 'rename' : null
    if (event.key === 'ArrowDown') return 'open'
    if (event.repeat) return null
    if (event.key.toLowerCase() === 'z') return 'undo'
    return event.key === 'Backspace' ? 'delete' : null
  }
  if (event.key === 'Enter') return 'open'
  if (event.metaKey || event.altKey || event.shiftKey || event.repeat) return null
  if (event.ctrlKey) return event.key.toLowerCase() === 'z' ? 'undo' : null
  return event.key === 'Delete' ? 'delete' : null
}
