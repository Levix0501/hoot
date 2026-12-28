import { describe, expect, it } from 'vitest'
import { digitOf, sessionShortcut } from './session-shortcuts'

const press = (
  key: string,
  code: string,
  modifiers: { shift?: boolean; ctrl?: boolean; alt?: boolean } = {},
) =>
  sessionShortcut({
    key,
    code,
    metaKey: true,
    shiftKey: modifiers.shift ?? false,
    ctrlKey: modifiers.ctrl ?? false,
    altKey: modifiers.alt ?? false,
    isComposing: false,
  })

describe('digitOf', () => {
  it('takes a digit by its place on the number row, or by what is typed', () => {
    expect(digitOf({ code: 'Digit3', key: '3' })).toBe(3)
    // A layout where the number row types other characters.
    expect(digitOf({ code: 'Digit3', key: '"' })).toBe(3)
    expect(digitOf({ code: 'Numpad9', key: '9' })).toBe(9)
    expect(digitOf({ code: 'Digit0', key: '0' })).toBeNull()
    expect(digitOf({ code: 'KeyA', key: 'a' })).toBeNull()
    expect(digitOf({ code: 'F1', key: 'F1' })).toBeNull()
  })
})

describe('sessionShortcut', () => {
  it('selects the session at the place of the digit', () => {
    expect(press('1', 'Digit1')).toEqual({ kind: 'select', index: 0 })
    expect(press('9', 'Digit9')).toEqual({ kind: 'select', index: 8 })
    // A layout where the number row types other characters.
    expect(press('&', 'Digit1')).toEqual({ kind: 'select', index: 0 })
    expect(press('0', 'Digit0')).toBeNull()
  })

  it('selects the next and previous session with Shift and the brackets', () => {
    expect(press('}', 'BracketRight', { shift: true })).toEqual({ kind: 'next' })
    expect(press('{', 'BracketLeft', { shift: true })).toEqual({ kind: 'previous' })
  })

  it('goes back and forward with the brackets alone', () => {
    expect(press('[', 'BracketLeft')).toEqual({ kind: 'back' })
    expect(press(']', 'BracketRight')).toEqual({ kind: 'forward' })
    expect(press('[', 'BracketLeft', { ctrl: true })).toBeNull()
  })

  it('opens a new tab with T', () => {
    expect(press('t', 'KeyT')).toEqual({ kind: 'new-tab' })
    expect(press('T', 'KeyT', { shift: true })).toBeNull()
  })

  it('closes the current tab with W', () => {
    expect(press('w', 'KeyW')).toEqual({ kind: 'close' })
    expect(press('W', 'KeyW')).toEqual({ kind: 'close' })
    expect(press('W', 'KeyW', { shift: true })).toBeNull()
  })

  it('shows or hides the file panel with Shift and E', () => {
    expect(press('E', 'KeyE', { shift: true })).toEqual({ kind: 'files' })
    expect(press('e', 'KeyE')).toBeNull()
  })

  it('shows a session as a chat, or its terminal again, with Shift and J', () => {
    expect(press('J', 'KeyJ', { shift: true })).toEqual({ kind: 'chat' })
    expect(press('j', 'KeyJ')).toBeNull()
  })

  it('shows the settings with the comma', () => {
    expect(press(',', 'Comma')).toEqual({ kind: 'settings' })
    expect(press('<', 'Comma', { shift: true })).toBeNull()
    expect(press(',', 'Comma', { ctrl: true })).toBeNull()
  })

  it('splits the focused pane to the right with D and downward with Shift and D', () => {
    expect(press('d', 'KeyD')).toEqual({ kind: 'split', side: 'right' })
    expect(press('D', 'KeyD', { shift: true })).toEqual({ kind: 'split', side: 'bottom' })
    expect(press('d', 'KeyD', { ctrl: true })).toBeNull()
  })

  it('focuses a neighbor with Option and an arrow, and moves a divider with Control', () => {
    expect(press('ArrowLeft', 'ArrowLeft', { alt: true })).toEqual({
      kind: 'focus-pane',
      direction: 'left',
    })
    expect(press('ArrowDown', 'ArrowDown', { ctrl: true })).toEqual({
      kind: 'move-divider',
      direction: 'down',
    })
    expect(press('ArrowUp', 'ArrowUp')).toBeNull()
    expect(press('ArrowUp', 'ArrowUp', { alt: true, ctrl: true })).toBeNull()
    expect(press('ArrowUp', 'ArrowUp', { alt: true, shift: true })).toBeNull()
  })

  it('shares the room evenly with Control and =, and zooms with Shift and Return', () => {
    expect(press('=', 'Equal', { ctrl: true })).toEqual({ kind: 'equalize-panes' })
    expect(press('=', 'Equal')).toBeNull()
    expect(press('Enter', 'Enter', { shift: true })).toEqual({ kind: 'zoom-pane' })
    expect(press('Enter', 'Enter')).toBeNull()
  })

  it('ignores other keys and other modifiers', () => {
    expect(press('a', 'KeyA')).toBeNull()
    expect(press('1', 'Digit1', { ctrl: true })).toBeNull()
    expect(
      sessionShortcut({
        key: '1',
        code: 'Digit1',
        metaKey: false,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        isComposing: false,
      }),
    ).toBeNull()
  })
})
