import {
  formatShortcut,
  isSubmitShortcut,
  isUndoShortcut,
  shortcutLabels,
  type ModifierKeyEvent,
  type SubmitKeyEvent,
} from '../../shared/shortcuts'
import { api } from './api'

/** Modifier keycap labels for the current platform (`⌘`/`⌥`/`⇧` on macOS, `Ctrl`/`Alt`/`Shift` elsewhere). */
export const MODIFIER_KEYS = shortcutLabels(api.primaryModifier)

/** Whether `event` is a composer or dialog submit shortcut on this platform. */
export function isSubmitKey(
  event: SubmitKeyEvent,
  options?: { allowAlt?: boolean; allowShift?: boolean },
): boolean {
  return isSubmitShortcut(event, api.primaryModifier, options)
}

/** Whether `event` is what undoes in a field on this platform. */
export function isUndoKey(event: ModifierKeyEvent & { key: string }): boolean {
  return isUndoShortcut(event, api.primaryModifier)
}

/** Formats a primary-modifier shortcut for display on this platform. */
export function formatModShortcut(parts: { shift?: boolean; alt?: boolean; key: string }): string {
  return formatShortcut(api.primaryModifier, parts)
}

/** Where keys typed are not shortcuts: fields, editors, terminals, menus and dialogs. */
const TYPING_OR_OVERLAY = [
  'input',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
  '.xterm',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="combobox"]',
].join(', ')

/** Whether a key pressed with the focus on `target` belongs to what has the focus. */
export function isTypingOrOverlayTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(TYPING_OR_OVERLAY) !== null
}
