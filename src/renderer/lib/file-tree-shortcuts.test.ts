import { describe, expect, it } from 'vitest'
import type { PrimaryModifier } from '../../shared/shortcuts'
import { fileTreeShortcut } from './file-tree-shortcuts'

const press = (
  key: string,
  primary: PrimaryModifier,
  modifiers: { meta?: boolean; shift?: boolean; ctrl?: boolean; alt?: boolean } = {},
  options: { repeat?: boolean; composing?: boolean } = {},
) =>
  fileTreeShortcut(
    {
      key,
      metaKey: modifiers.meta ?? false,
      shiftKey: modifiers.shift ?? false,
      ctrlKey: modifiers.ctrl ?? false,
      altKey: modifiers.alt ?? false,
      isComposing: options.composing ?? false,
      repeat: options.repeat ?? false,
    },
    primary,
  )

describe('fileTreeShortcut on macOS', () => {
  it('renames with Return, as in Finder', () => {
    expect(press('Enter', 'meta')).toBe('rename')
  })

  it('opens with ⌘↓, as in Finder', () => {
    expect(press('ArrowDown', 'meta', { meta: true })).toBe('open')
    expect(press('ArrowDown', 'meta')).toBeNull()
  })

  it('deletes with ⌘⌫', () => {
    expect(press('Backspace', 'meta', { meta: true })).toBe('delete')
    expect(press('Backspace', 'meta')).toBeNull()
    expect(press('Delete', 'meta')).toBeNull()
  })

  it('undoes with ⌘Z', () => {
    expect(press('z', 'meta', { meta: true })).toBe('undo')
    // With Caps Lock.
    expect(press('Z', 'meta', { meta: true })).toBe('undo')
    expect(press('z', 'meta')).toBeNull()
    expect(press('z', 'meta', { ctrl: true })).toBeNull()
  })

  it('takes Return or ⌘↓ with another modifier for nothing', () => {
    for (const modifiers of [{ meta: true }, { shift: true }, { ctrl: true }, { alt: true }]) {
      expect(press('Enter', 'meta', modifiers)).toBeNull()
    }
    for (const modifiers of [{ shift: true }, { ctrl: true }, { alt: true }]) {
      expect(press('ArrowDown', 'meta', { meta: true, ...modifiers })).toBeNull()
      expect(press('Backspace', 'meta', { meta: true, ...modifiers })).toBeNull()
      expect(press('z', 'meta', { meta: true, ...modifiers })).toBeNull()
    }
  })

  it('renames, deletes and undoes once for a held key', () => {
    expect(press('Enter', 'meta', {}, { repeat: true })).toBeNull()
    expect(press('Backspace', 'meta', { meta: true }, { repeat: true })).toBeNull()
    expect(press('z', 'meta', { meta: true }, { repeat: true })).toBeNull()
  })
})

describe('fileTreeShortcut on Windows and Linux', () => {
  it('opens with Enter, as in File Explorer', () => {
    expect(press('Enter', 'ctrl')).toBe('open')
    expect(press('Enter', 'ctrl', { ctrl: true })).toBe('open')
    expect(press('ArrowDown', 'ctrl', { ctrl: true })).toBeNull()
  })

  it('deletes with Delete', () => {
    expect(press('Delete', 'ctrl')).toBe('delete')
    expect(press('Delete', 'ctrl', { ctrl: true })).toBeNull()
    expect(press('Delete', 'ctrl', { shift: true })).toBeNull()
    expect(press('Delete', 'ctrl', {}, { repeat: true })).toBeNull()
    expect(press('Backspace', 'ctrl', { ctrl: true })).toBeNull()
  })

  it('undoes with Ctrl+Z', () => {
    expect(press('z', 'ctrl', { ctrl: true })).toBe('undo')
    expect(press('Z', 'ctrl', { ctrl: true })).toBe('undo')
    expect(press('z', 'ctrl')).toBeNull()
    expect(press('z', 'ctrl', { meta: true })).toBeNull()
    expect(press('Z', 'ctrl', { ctrl: true, shift: true })).toBeNull()
    expect(press('z', 'ctrl', { ctrl: true }, { repeat: true })).toBeNull()
  })
})

it('renames with F2 on every platform', () => {
  for (const primary of ['meta', 'ctrl'] as const) {
    expect(press('F2', primary)).toBe('rename')
    expect(press('F2', primary, { shift: true })).toBeNull()
    expect(press('F2', primary, {}, { repeat: true })).toBeNull()
  }
})

it('takes nothing while a key composes text', () => {
  for (const primary of ['meta', 'ctrl'] as const) {
    expect(press('Enter', primary, {}, { composing: true })).toBeNull()
  }
})
