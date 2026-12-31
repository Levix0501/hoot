import { describe, expect, it } from 'vitest'
import {
  formatShortcut,
  hasPrimaryModifier,
  isSubmitShortcut,
  isUndoShortcut,
  primaryModifierFor,
  shortcutLabels,
  type SubmitKeyEvent,
} from './shortcuts'

const press = (
  key: string,
  modifiers: { meta?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean } = {},
  options: { composing?: boolean; nativeComposing?: boolean } = {},
): SubmitKeyEvent => ({
  key,
  metaKey: modifiers.meta ?? false,
  ctrlKey: modifiers.ctrl ?? false,
  altKey: modifiers.alt ?? false,
  shiftKey: modifiers.shift ?? false,
  isComposing: options.composing,
  nativeEvent:
    options.nativeComposing !== undefined ? { isComposing: options.nativeComposing } : undefined,
})

describe('primaryModifierFor', () => {
  it('uses meta on macOS and ctrl on Windows and Linux', () => {
    expect(primaryModifierFor('darwin')).toBe('meta')
    expect(primaryModifierFor('win32')).toBe('ctrl')
    expect(primaryModifierFor('linux')).toBe('ctrl')
  })
})

describe('hasPrimaryModifier', () => {
  it('matches only the platform primary modifier without the other', () => {
    expect(hasPrimaryModifier({ metaKey: true, ctrlKey: false }, 'meta')).toBe(true)
    expect(hasPrimaryModifier({ metaKey: false, ctrlKey: true }, 'meta')).toBe(false)
    expect(hasPrimaryModifier({ metaKey: true, ctrlKey: true }, 'meta')).toBe(false)

    expect(hasPrimaryModifier({ metaKey: false, ctrlKey: true }, 'ctrl')).toBe(true)
    expect(hasPrimaryModifier({ metaKey: true, ctrlKey: false }, 'ctrl')).toBe(false)
    expect(hasPrimaryModifier({ metaKey: true, ctrlKey: true }, 'ctrl')).toBe(false)
  })
})

describe('isSubmitShortcut', () => {
  it('matches Command+Enter on macOS and Ctrl+Enter on Windows/Linux', () => {
    expect(isSubmitShortcut(press('Enter', { meta: true }), 'meta')).toBe(true)
    expect(isSubmitShortcut(press('Enter', { ctrl: true }), 'meta')).toBe(false)

    expect(isSubmitShortcut(press('Enter', { ctrl: true }), 'ctrl')).toBe(true)
    expect(isSubmitShortcut(press('Enter', { meta: true }), 'ctrl')).toBe(false)
  })

  it('rejects Enter without modifier, other keys, and IME composing events', () => {
    expect(isSubmitShortcut(press('Enter'), 'meta')).toBe(false)
    expect(isSubmitShortcut(press('Enter'), 'ctrl')).toBe(false)
    expect(isSubmitShortcut(press('a', { ctrl: true }), 'ctrl')).toBe(false)
    expect(isSubmitShortcut(press('Enter', { ctrl: true }, { composing: true }), 'ctrl')).toBe(
      false,
    )
    expect(
      isSubmitShortcut(press('Enter', { ctrl: true }, { nativeComposing: true }), 'ctrl'),
    ).toBe(false)
  })

  it('allows Alt or Shift only when requested', () => {
    expect(isSubmitShortcut(press('Enter', { meta: true, alt: true }), 'meta')).toBe(false)
    expect(
      isSubmitShortcut(press('Enter', { meta: true, alt: true }), 'meta', { allowAlt: true }),
    ).toBe(true)
    expect(
      isSubmitShortcut(press('Enter', { ctrl: true, alt: true }), 'ctrl', { allowAlt: true }),
    ).toBe(true)
    expect(
      isSubmitShortcut(press('Enter', { ctrl: true, shift: true }), 'ctrl', { allowAlt: true }),
    ).toBe(false)

    expect(isSubmitShortcut(press('Enter', { ctrl: true, shift: true }), 'ctrl')).toBe(false)
    expect(
      isSubmitShortcut(press('Enter', { ctrl: true, shift: true }), 'ctrl', { allowShift: true }),
    ).toBe(true)
    expect(
      isSubmitShortcut(press('Enter', { meta: true, shift: true }), 'meta', { allowShift: true }),
    ).toBe(true)
    expect(
      isSubmitShortcut(press('Enter', { ctrl: true, alt: true }), 'ctrl', { allowShift: true }),
    ).toBe(false)
  })
})

describe('isUndoShortcut', () => {
  it('matches Command+Z on macOS and Ctrl+Z on Windows/Linux, with nothing else held', () => {
    expect(isUndoShortcut(press('z', { meta: true }), 'meta')).toBe(true)
    // As with Caps Lock on.
    expect(isUndoShortcut(press('Z', { ctrl: true }), 'ctrl')).toBe(true)

    expect(isUndoShortcut(press('z', { ctrl: true }), 'meta')).toBe(false)
    expect(isUndoShortcut(press('Z', { meta: true, shift: true }), 'meta')).toBe(false)
    expect(isUndoShortcut(press('z', { ctrl: true, alt: true }), 'ctrl')).toBe(false)
    expect(isUndoShortcut(press('z'), 'meta')).toBe(false)
  })
})

describe('shortcutLabels and formatShortcut', () => {
  it('returns Mac symbols for meta and PC labels for ctrl', () => {
    expect(shortcutLabels('meta')).toEqual({
      mod: '⌘',
      alt: '⌥',
      shift: '⇧',
      submitAriaShortcut: 'Meta+Enter',
    })
    expect(shortcutLabels('ctrl')).toEqual({
      mod: 'Ctrl',
      alt: 'Alt',
      shift: 'Shift',
      submitAriaShortcut: 'Control+Enter',
    })
  })

  it('formats inline shortcuts per platform', () => {
    expect(formatShortcut('meta', { key: 'Enter' })).toBe('⌘ Enter')
    expect(formatShortcut('ctrl', { key: 'Enter' })).toBe('Ctrl+Enter')
    expect(formatShortcut('meta', { shift: true, key: 'O' })).toBe('⌘⇧O')
    expect(formatShortcut('ctrl', { shift: true, key: 'O' })).toBe('Ctrl+Shift+O')
    expect(formatShortcut('meta', { alt: true, key: 'Enter' })).toBe('⌘⌥ Enter')
    expect(formatShortcut('ctrl', { alt: true, key: 'Enter' })).toBe('Ctrl+Alt+Enter')
    expect(formatShortcut('ctrl', { key: 'Backspace' })).toBe('Ctrl+Backspace')
  })
})
