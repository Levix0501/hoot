import type { PrimaryModifier } from '../../shared/shortcuts'

/**
 * A command of the file tree's keys: open the focused file with its editor
 * focused, rename the focused entry, or delete the selected entries.
 */
export type FileTreeShortcut = 'open' | 'rename' | 'delete'

type FileTreeKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'repeat'
>

/**
 * The command of a key pressed in the file tree, outside the field of a row
 * that takes a name, as in the platform's file manager and in VS Code. On
 * macOS, as in Finder, Return renames, ⌘↓ opens and ⌘⌫ deletes. On Windows
 * and Linux, as in File Explorer, Enter opens and Delete deletes. F2, which
 * renames, is the tree's own key, on every platform. A held key renames, or
 * deletes, once.
 */
export function fileTreeShortcut(
  event: FileTreeKeyEvent,
  modifier: PrimaryModifier,
): FileTreeShortcut | null {
  if (event.isComposing) return null
  if (modifier === 'meta') {
    if (event.ctrlKey || event.altKey || event.shiftKey) return null
    if (!event.metaKey) return event.key === 'Enter' && !event.repeat ? 'rename' : null
    if (event.key === 'ArrowDown') return 'open'
    return event.key === 'Backspace' && !event.repeat ? 'delete' : null
  }
  if (event.key === 'Enter') return 'open'
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat) return null
  return event.key === 'Delete' ? 'delete' : null
}
