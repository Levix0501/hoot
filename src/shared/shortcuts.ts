/**
 * The primary keyboard modifier on a platform: Command (`meta`) on macOS,
 * Control (`ctrl`) on Windows and Linux.
 */
export type PrimaryModifier = 'meta' | 'ctrl'

/** Which primary modifier keyboard shortcuts use on `platform` (a `process.platform` value). */
export function primaryModifierFor(platform: string): PrimaryModifier {
  return platform === 'darwin' ? 'meta' : 'ctrl'
}

export interface ModifierKeyEvent {
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export interface SubmitKeyEvent extends ModifierKeyEvent {
  key: string
  isComposing?: boolean
  nativeEvent?: { isComposing: boolean }
}

/**
 * Whether `event` holds the platform's primary modifier without the other
 * platform's primary modifier (⌘ without Ctrl on macOS, Ctrl without Meta on
 * Windows and Linux).
 */
export function hasPrimaryModifier(
  event: Pick<ModifierKeyEvent, 'metaKey' | 'ctrlKey'>,
  modifier: PrimaryModifier,
): boolean {
  return modifier === 'meta' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

/**
 * Whether `event` is a composer or dialog submit shortcut: ⌘ Enter on macOS,
 * Ctrl+Enter on Windows and Linux. Enable `allowAlt` or `allowShift` when the
 * caller distinguishes a secondary action (such as ⌘⌥ Enter / Ctrl+Alt+Enter
 * to create and open/run, or ⌘⇧ Enter / Ctrl+Shift+Enter to create another).
 */
export function isSubmitShortcut(
  event: SubmitKeyEvent,
  modifier: PrimaryModifier,
  options: { allowAlt?: boolean; allowShift?: boolean } = {},
): boolean {
  const composing = event.isComposing === true || event.nativeEvent?.isComposing === true
  if (composing || event.key !== 'Enter') return false
  if (!hasPrimaryModifier(event, modifier)) return false
  if (!options.allowAlt && event.altKey) return false
  if (!options.allowShift && event.shiftKey) return false
  return true
}

/** Whether `event` is what undoes in a field: ⌘Z on macOS, Ctrl+Z on Windows and Linux. */
export function isUndoShortcut(
  event: ModifierKeyEvent & { key: string },
  modifier: PrimaryModifier,
): boolean {
  if (!hasPrimaryModifier(event, modifier) || event.altKey || event.shiftKey) return false
  return event.key.toLowerCase() === 'z'
}

/** Display labels and ARIA names for modifier keys on this platform. */
export interface ShortcutLabels {
  /** Primary modifier keycap label: `⌘` on macOS, `Ctrl` on Windows and Linux. */
  mod: string
  /** Alt / Option keycap label: `⌥` on macOS, `Alt` on Windows and Linux. */
  alt: string
  /** Shift keycap label: `⇧` on macOS, `Shift` on Windows and Linux. */
  shift: string
  /** WAI-ARIA `aria-keyshortcuts` value for the primary submit chord. */
  submitAriaShortcut: string
}

/** Modifier keycap labels and ARIA shortcut names for `modifier`. */
export function shortcutLabels(modifier: PrimaryModifier): ShortcutLabels {
  if (modifier === 'meta') {
    return {
      mod: '⌘',
      alt: '⌥',
      shift: '⇧',
      submitAriaShortcut: 'Meta+Enter',
    }
  }
  return {
    mod: 'Ctrl',
    alt: 'Alt',
    shift: 'Shift',
    submitAriaShortcut: 'Control+Enter',
  }
}

/**
 * Formats a chord into a single inline shortcut label, such as `⌘⇧O` or
 * `⌘ Enter` on macOS, and `Ctrl+Shift+O` or `Ctrl+Enter` on Windows and Linux.
 */
export function formatShortcut(
  modifier: PrimaryModifier,
  parts: { shift?: boolean; alt?: boolean; key: string },
): string {
  const labels = shortcutLabels(modifier)
  if (modifier === 'meta') {
    const mods = `${labels.mod}${parts.alt ? labels.alt : ''}${parts.shift ? labels.shift : ''}`
    return parts.key.length > 1 ? `${mods} ${parts.key}` : `${mods}${parts.key}`
  }
  const tokens = [labels.mod]
  if (parts.alt) tokens.push(labels.alt)
  if (parts.shift) tokens.push(labels.shift)
  tokens.push(parts.key)
  return tokens.join('+')
}
